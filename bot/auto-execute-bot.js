// Automated Arbitrage Bot — straightforward execution runner
// All 6 pairs, 4 DEXes, real on-chain prices, executes best opportunity each scan

const ethers = require('ethers');
require('dotenv').config();
const { fetchAllV2Prices }  = require('./lib/prices');
const { isGasAcceptable }   = require('./lib/gas');
const { findOpportunities, encodeArbitrageParams } = require('./lib/opportunities');
const { getCexPrices }      = require('./cex-feed');

// ── Config ────────────────────────────────────────────────────────────────────
const DEXES = {
    SushiSwap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    Camelot:   '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    TraderJoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
    Fraxswap:  '0x6E9e3E906fA956c9F0e20DF49dD63bA8b7FdA41B',
};

const PAIRS = [
    { name: 'WETH/USDC', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/USDT', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/DAI',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'USDC/USDT', tokenIn: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: 1_000_000_000n,         tokenInDecimals: 6,  tokenOutDecimals: 6  },
    { name: 'WETH/ARB',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0x912CE59144191C1204E64559FE8253a0e49E6548', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'ARB/USDC',  tokenIn: '0x912CE59144191C1204E64559FE8253a0e49E6548', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
];

const BOT_ABI = ['function executeArbitrage(address asset, uint256 amount, bytes calldata params) external'];

const MIN_PROFIT_ETH  = parseFloat(process.env.MIN_PROFIT_ETH  || '0.01');
const MAX_GAS_GWEI    = parseFloat(process.env.MAX_GAS_GWEI    || '0.5');
const LOAN_AMOUNT     = ethers.parseEther(process.env.LOAN_AMOUNT_ETH || '10');
const INTERVAL_MS     = parseInt(process.env.CHECK_INTERVAL    || '5000');

// ── State ─────────────────────────────────────────────────────────────────────
const stats    = { scans: 0, found: 0, executed: 0, wins: 0, reverts: 0, startTime: Date.now() };
let executing  = false;

// ── Execution ─────────────────────────────────────────────────────────────────

async function execute(opp, bot) {
    executing = true;
    stats.executed++;
    console.log(`[EXEC] ${opp.pair.name} | ${opp.buyDex} → ${opp.sellDex} | ${opp.netProfit.toFixed(6)} ETH`);

    try {
        const params = encodeArbitrageParams(
            opp.pair.tokenIn,
            opp.pair.tokenOut,
            opp.buyRouter,
            opp.sellRouter,
            MIN_PROFIT_ETH,
        );

        const tx = await bot.executeArbitrage(opp.pair.tokenIn, LOAN_AMOUNT, params, { gasLimit: 500_000 });
        console.log(`[EXEC] Submitted: ${tx.hash}`);
        const receipt = await tx.wait();

        if (receipt.status === 1) {
            stats.wins++;
            console.log(`[EXEC] Confirmed in block ${receipt.blockNumber}`);
        } else {
            stats.reverts++;
            console.log(`[EXEC] Reverted in block ${receipt.blockNumber}`);
        }
    } catch (err) {
        stats.reverts++;
        console.log(`[EXEC] Failed: ${err.reason ?? err.shortMessage ?? err.message}`);
    } finally {
        executing = false;
    }
}

function printStats() {
    const uptime = Math.floor((Date.now() - stats.startTime) / 60_000);
    const rate   = stats.executed > 0 ? Math.round(stats.wins / stats.executed * 100) : 0;
    console.log(
        `[STATS] Uptime: ${uptime}m | Scans: ${stats.scans} | Found: ${stats.found} | ` +
        `Executed: ${stats.executed} | Win rate: ${rate}% (${stats.wins}/${stats.executed})`
    );
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
    if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) {
        console.error('RPC_URL and PRIVATE_KEY must be set in .env');
        process.exit(1);
    }

    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const wallet   = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
    const bot      = process.env.BOT_CONTRACT_ADDRESS
        ? new ethers.Contract(process.env.BOT_CONTRACT_ADDRESS, BOT_ABI, wallet)
        : null;

    const block   = await provider.getBlockNumber();
    const balance = await provider.getBalance(wallet.address);

    console.log('Automated Arbitrage Bot');
    console.log(`Block: ${block} | Wallet: ${wallet.address}`);
    console.log(`Balance: ${ethers.formatEther(balance)} ETH`);
    console.log(`Contract: ${process.env.BOT_CONTRACT_ADDRESS ?? 'not deployed — monitor only'}`);
    console.log(`Min profit: ${MIN_PROFIT_ETH} ETH | Loan: ${process.env.LOAN_AMOUNT_ETH ?? 10} ETH\n`);

    setInterval(async () => {
        if (executing) return;

        try {
            const { ok, gwei } = await isGasAcceptable(provider, MAX_GAS_GWEI);
            if (!ok) { console.log(`[GAS] ${gwei.toFixed(3)} gwei > max — skipping`); return; }

            stats.scans++;
            const [results, cexPrices] = await Promise.all([
                fetchAllV2Prices(DEXES, PAIRS, provider),
                getCexPrices(),
            ]);

            const opps  = findOpportunities(results, cexPrices, MIN_PROFIT_ETH);
            const okCnt = results.filter(r => r.price !== null).length;
            const ts    = new Date().toISOString().slice(11, 19);

            if (opps.length === 0) {
                console.log(`[${ts}] Scan #${stats.scans} | ${okCnt}/${results.length} prices | No opportunities`);
                return;
            }

            stats.found += opps.length;
            console.log(`\n[${ts}] ${opps.length} opportunity/ies found:`);
            for (const opp of opps) {
                console.log(
                    `  ${opp.pair.name} | ${opp.buyDex} → ${opp.sellDex} | ` +
                    `${opp.spreadPct.toFixed(4)}% | ${opp.netProfit.toFixed(6)} ETH`
                );
            }

            if (bot) {
                await execute(opps[0], bot);
                printStats();
            }
        } catch (err) {
            console.error(`[ERROR] ${err.message}`);
        }
    }, INTERVAL_MS);
}

main().catch(err => { console.error(err); process.exit(1); });
