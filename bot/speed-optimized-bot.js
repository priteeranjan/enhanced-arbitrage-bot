// Speed-Optimized Arbitrage Bot
// Pre-caches all contract instances at startup. Uses live gas pricing from feeData
// rather than a fixed value — fixed gas risks overpaying or getting stuck below base fee.

const ethers = require('ethers');
require('dotenv').config();
const { fetchAllV2Prices }  = require('./lib/prices');
const { isGasAcceptable }   = require('./lib/gas');
const { findOpportunities, encodeArbitrageParams } = require('./lib/opportunities');
const { getCexPrices }      = require('./cex-feed');

// ── Pre-create at module load (speed optimization 1) ─────────────────────────
const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
const wallet   = process.env.PRIVATE_KEY ? new ethers.Wallet(process.env.PRIVATE_KEY, provider) : null;

const DEXES = {
    SushiSwap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    Camelot:   '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    TraderJoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
    Fraxswap:  '0x6E9e3E906fA956c9F0e20DF49dD63bA8b7FdA41B',
};

const PAIRS = [
    { name: 'WETH/USDC', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/USDT', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/ARB',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0x912CE59144191C1204E64559FE8253a0e49E6548', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'ARB/USDC',  tokenIn: '0x912CE59144191C1204E64559FE8253a0e49E6548', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
];

const BOT_ABI = ['function executeArbitrage(address asset, uint256 amount, bytes calldata params) external'];

// Pre-create contract instance (speed optimization 2)
const bot = (wallet && process.env.BOT_CONTRACT_ADDRESS)
    ? new ethers.Contract(process.env.BOT_CONTRACT_ADDRESS, BOT_ABI, wallet)
    : null;

const MIN_PROFIT_ETH  = parseFloat(process.env.MIN_PROFIT_ETH  || '0.01');
const MAX_GAS_GWEI    = parseFloat(process.env.MAX_GAS_GWEI    || '0.5');
const LOAN_AMOUNT     = ethers.parseEther(process.env.LOAN_AMOUNT_ETH || '10');
const INTERVAL_MS     = parseInt(process.env.CHECK_INTERVAL    || '3000');

const stats = { scans: 0, found: 0, executed: 0, wins: 0, reverts: 0 };
let executing = false;

// ── Execution ─────────────────────────────────────────────────────────────────

async function executeArbitrage(opp, feeData) {
    executing = true;
    stats.executed++;

    // Encode params inline (speed optimization 3 — no re-instantiation)
    const params = encodeArbitrageParams(
        opp.pair.tokenIn,
        opp.pair.tokenOut,
        opp.buyRouter,
        opp.sellRouter,
        MIN_PROFIT_ETH,
        120, // 2-minute deadline (faster expiry reduces stale-tx risk)
    );

    console.log(`[EXEC] ${opp.pair.name} | ${opp.buyDex} → ${opp.sellDex} | ${opp.spreadPct.toFixed(4)}% | ${opp.netProfit.toFixed(6)} ETH`);

    try {
        const tx = await bot.executeArbitrage(opp.pair.tokenIn, LOAN_AMOUNT, params, {
            gasLimit: 450_000,
            maxFeePerGas:         feeData.maxFeePerGas,
            maxPriorityFeePerGas: feeData.maxPriorityFeePerGas,
        });
        console.log(`[EXEC] Submitted: ${tx.hash}`);

        // Wait for 1 confirmation only (speed optimization 4)
        const receipt = await tx.wait(1);
        if (receipt.status === 1) {
            stats.wins++;
            console.log(`[EXEC] Confirmed block ${receipt.blockNumber}`);
        } else {
            stats.reverts++;
            console.log(`[EXEC] Reverted block ${receipt.blockNumber}`);
        }
    } catch (err) {
        stats.reverts++;
        console.log(`[EXEC] Failed: ${err.reason ?? err.shortMessage ?? err.message}`);
    } finally {
        executing = false;
    }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
    if (!process.env.RPC_URL) { console.error('RPC_URL not set'); process.exit(1); }

    const block   = await provider.getBlockNumber();
    const balance = wallet ? await provider.getBalance(wallet.address) : 0n;

    console.log('Speed-Optimized Arbitrage Bot');
    console.log(`Block: ${block} | Balance: ${ethers.formatEther(balance)} ETH`);
    console.log(`Contract: ${process.env.BOT_CONTRACT_ADDRESS ?? 'not set — monitor only'}`);
    console.log(`Interval: ${INTERVAL_MS}ms | Min profit: ${MIN_PROFIT_ETH} ETH\n`);

    setInterval(async () => {
        if (executing) return; // no overlapping executions

        try {
            const { ok, gwei } = await isGasAcceptable(provider, MAX_GAS_GWEI);
            if (!ok) { process.stdout.write(`\r[GAS] ${gwei.toFixed(3)} gwei > max — waiting`); return; }

            stats.scans++;

            // Fetch prices, CEX data, and fee data concurrently
            const [results, cexPrices, feeData] = await Promise.all([
                fetchAllV2Prices(DEXES, PAIRS, provider),
                getCexPrices(),
                provider.getFeeData(),
            ]);

            const opportunities = findOpportunities(results, cexPrices, MIN_PROFIT_ETH);
            const successCount  = results.filter(r => r.price !== null).length;
            const ts = new Date().toISOString().slice(11, 19);

            if (opportunities.length === 0) {
                process.stdout.write(`\r[${ts}] Scan #${stats.scans} | ${successCount}/${results.length} | Gas: ${gwei.toFixed(3)} gwei | No opps   `);
                return;
            }

            const best = opportunities[0];
            stats.found++;
            console.log(`\n[${ts}] OPPORTUNITY | ${best.pair.name} | ${best.buyDex} → ${best.sellDex} | ${best.spreadPct.toFixed(4)}% | ${best.netProfit.toFixed(6)} ETH`);

            if (bot) {
                await executeArbitrage(best, feeData);
            }

            console.log(`[STATS] Scans: ${stats.scans} | Found: ${stats.found} | Executed: ${stats.executed} | Wins: ${stats.wins} | Reverts: ${stats.reverts}`);
        } catch (err) {
            console.error(`\n[ERROR] ${err.message}`);
        }
    }, INTERVAL_MS);
}

main().catch(err => { console.error(err); process.exit(1); });
