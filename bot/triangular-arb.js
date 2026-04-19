// Triangular Arbitrage Scanner — real on-chain 3-hop and 4-hop circular path detection
// Uses V2 getAmountsOut with the full token path in a single call per DEX

const ethers = require('ethers');
require('dotenv').config();
const { getV2MultiHopAmountOut } = require('./lib/prices');
const { isGasAcceptable }        = require('./lib/gas');
const { encodeArbitrageParams }  = require('./lib/opportunities');

// ── Paths ─────────────────────────────────────────────────────────────────────
// Each path must start and end with the same token
const PATHS = [
    {
        name:          'ETH-USDC-DAI-ETH',
        tokens:        ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1','0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8','0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1','0x82aF49447D8a07e3bd95BD0d56f35241523fBab1'],
        amountIn:      ethers.parseEther('1'),
        startDecimals: 18,
    },
    {
        name:          'ETH-USDT-USDC-ETH',
        tokens:        ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1','0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9','0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8','0x82aF49447D8a07e3bd95BD0d56f35241523fBab1'],
        amountIn:      ethers.parseEther('1'),
        startDecimals: 18,
    },
    {
        name:          'ETH-ARB-USDC-ETH',
        tokens:        ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1','0x912CE59144191C1204E64559FE8253a0e49E6548','0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8','0x82aF49447D8a07e3bd95BD0d56f35241523fBab1'],
        amountIn:      ethers.parseEther('1'),
        startDecimals: 18,
    },
    {
        name:          'USDC-USDT-DAI-USDC',
        tokens:        ['0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8','0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9','0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1','0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8'],
        amountIn:      1_000_000_000n, // 1000 USDC
        startDecimals: 6,
    },
    {
        name:          'ETH-USDC-USDT-DAI-ETH',
        tokens:        ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1','0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8','0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9','0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1','0x82aF49447D8a07e3bd95BD0d56f35241523fBab1'],
        amountIn:      ethers.parseEther('1'),
        startDecimals: 18,
    },
];

// ── DEXes ─────────────────────────────────────────────────────────────────────
const DEXES = {
    SushiSwap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    Camelot:   '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    TraderJoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
};

const BOT_ABI = ['function executeArbitrage(address asset, uint256 amount, bytes calldata params) external'];

// Aave flash loan fee + estimated gas for 3-4 swaps
const FLASH_FEE_PCT = 0.0009;
const GAS_COST_ETH  = 0.0005;

const MIN_PROFIT_ETH  = parseFloat(process.env.MIN_PROFIT_ETH  || '0.01');
const MAX_GAS_GWEI    = parseFloat(process.env.MAX_GAS_GWEI    || '0.5');
const LOAN_AMOUNT_ETH = parseFloat(process.env.LOAN_AMOUNT_ETH || '10');
const INTERVAL_MS     = parseInt(process.env.CHECK_INTERVAL    || '5000');

let scanCount = 0;
let executing = false;

// ── Path check ────────────────────────────────────────────────────────────────

async function checkPath(path, dexName, routerAddr, provider) {
    const amountOut = await getV2MultiHopAmountOut(routerAddr, path.tokens, path.amountIn, provider);
    if (amountOut === null) return null;

    const profitRaw = BigInt(amountOut) - BigInt(path.amountIn);
    const amountInHuman = Number(ethers.formatUnits(path.amountIn, path.startDecimals));
    const profitHuman   = Number(ethers.formatUnits(profitRaw,    path.startDecimals));

    // For stablecoin paths, convert profit to ETH equivalent (approximate)
    const profitEth = path.startDecimals === 18
        ? profitHuman
        : profitHuman / 1700; // rough ETH/USD for stablecoin paths

    const netProfit = profitEth - FLASH_FEE_PCT * amountInHuman - GAS_COST_ETH;
    const profitPct = (profitHuman / amountInHuman) * 100;

    return {
        path:      path.name,
        dex:       dexName,
        router:    routerAddr,
        tokens:    path.tokens,
        amountIn:  path.amountIn,
        hops:      path.tokens.length - 1,
        netProfit,
        profitPct,
    };
}

// ── Execution ─────────────────────────────────────────────────────────────────

async function executeTriangular(opp, bot, loanAmount) {
    executing = true;
    console.log(`[EXEC] TRIANGULAR | ${opp.path} | ${opp.dex} | ${opp.hops} hops | ${opp.netProfit.toFixed(6)} ETH`);

    try {
        // For triangular: tokenIn = tokenOut = first token in path
        const asset = opp.tokens[0];
        const params = encodeArbitrageParams(
            opp.tokens[0],
            opp.tokens[opp.tokens.length - 2], // intermediate tokenOut before returning
            opp.router,
            opp.router,
            MIN_PROFIT_ETH,
        );

        const tx = await bot.executeArbitrage(asset, loanAmount, params, { gasLimit: 600_000 });
        console.log(`[EXEC] Submitted: ${tx.hash}`);
        const receipt = await tx.wait();
        console.log(`[EXEC] Block ${receipt.blockNumber} | Status: ${receipt.status === 1 ? 'success' : 'reverted'}`);
    } catch (err) {
        console.log(`[EXEC] Failed: ${err.reason ?? err.shortMessage ?? err.message}`);
    } finally {
        executing = false;
    }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
    if (!process.env.RPC_URL) { console.error('RPC_URL not set in .env'); process.exit(1); }

    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const wallet   = process.env.PRIVATE_KEY ? new ethers.Wallet(process.env.PRIVATE_KEY, provider) : null;
    const bot      = (wallet && process.env.BOT_CONTRACT_ADDRESS)
        ? new ethers.Contract(process.env.BOT_CONTRACT_ADDRESS, BOT_ABI, wallet)
        : null;

    const loanAmount = ethers.parseEther(LOAN_AMOUNT_ETH.toString());

    console.log('Triangular Arbitrage Scanner');
    console.log(`Paths: ${PATHS.length} | DEXes: ${Object.keys(DEXES).length} | Total checks: ${PATHS.length * Object.keys(DEXES).length}`);
    console.log(`Min profit: ${MIN_PROFIT_ETH} ETH | Contract: ${process.env.BOT_CONTRACT_ADDRESS ?? 'monitor only'}\n`);

    setInterval(async () => {
        if (executing) return;

        try {
            const { ok, gwei } = await isGasAcceptable(provider, MAX_GAS_GWEI);
            if (!ok) { console.log(`[GAS] ${gwei.toFixed(3)} gwei > max — skipping`); return; }

            scanCount++;
            const tasks = [];
            for (const [dexName, routerAddr] of Object.entries(DEXES)) {
                for (const path of PATHS) {
                    tasks.push(checkPath(path, dexName, routerAddr, provider));
                }
            }

            const results = (await Promise.all(tasks))
                .filter(r => r !== null && r.netProfit >= MIN_PROFIT_ETH)
                .sort((a, b) => b.netProfit - a.netProfit);

            const ts = new Date().toISOString().slice(11, 19);

            if (results.length === 0) {
                console.log(`[${ts}] Scan #${scanCount} | ${PATHS.length * Object.keys(DEXES).length} paths | Gas: ${gwei.toFixed(3)} gwei | No opportunities`);
                return;
            }

            console.log(`\n[${ts}] Scan #${scanCount} | Gas: ${gwei.toFixed(3)} gwei`);
            for (const r of results) {
                console.log(
                    `  TRIANGULAR | ${r.path} | ${r.dex} | ` +
                    `${r.hops} hops | Profit: ${r.netProfit.toFixed(6)} ETH (${r.profitPct.toFixed(4)}%)`
                );
            }

            if (bot) {
                await executeTriangular(results[0], bot, loanAmount);
            }
        } catch (err) {
            console.error(`[ERROR] ${err.message}`);
        }
    }, INTERVAL_MS);
}

main().catch(err => { console.error(err); process.exit(1); });
