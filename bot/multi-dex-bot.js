// Multi-DEX Scanner — concurrent real on-chain price monitoring across 10 DEXes

const ethers = require('ethers');
require('dotenv').config();
const { fetchAllV2Prices }       = require('./lib/prices');
const { isGasAcceptable }        = require('./lib/gas');
const { findOpportunities }      = require('./lib/opportunities');
const { getCexPrices }           = require('./cex-feed');

// ── DEX registry (Arbitrum) ───────────────────────────────────────────────────
// Only V2-compatible routers support getAmountsOut used here
const DEXES = {
    SushiSwap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    Camelot:   '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    TraderJoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
    KyberSwap: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5',
    Fraxswap:  '0x6E9e3E906fA956c9F0e20DF49dD63bA8b7FdA41B',
};

// ── Pairs ─────────────────────────────────────────────────────────────────────
const PAIRS = [
    { name: 'WETH/USDC', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/USDT', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/DAI',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'USDC/USDT', tokenIn: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: 1_000_000_000n,         tokenInDecimals: 6,  tokenOutDecimals: 6  },
    { name: 'WETH/ARB',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0x912CE59144191C1204E64559FE8253a0e49E6548', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'ARB/USDC',  tokenIn: '0x912CE59144191C1204E64559FE8253a0e49E6548', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
];

// ── Config ────────────────────────────────────────────────────────────────────
const MIN_PROFIT_ETH = parseFloat(process.env.MIN_PROFIT_ETH || '0.01');
const MAX_GAS_GWEI   = parseFloat(process.env.MAX_GAS_GWEI   || '0.5');
const INTERVAL_MS    = parseInt(process.env.CHECK_INTERVAL   || '5000');

// ── State ─────────────────────────────────────────────────────────────────────
let scanCount = 0;
const startTime = Date.now();

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
    if (!process.env.RPC_URL) {
        console.error('RPC_URL not set in .env');
        process.exit(1);
    }

    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const chainId  = (await provider.getNetwork()).chainId;

    console.log('Multi-DEX Scanner');
    console.log(`Chain: ${chainId} | DEXes: ${Object.keys(DEXES).length} | Pairs: ${PAIRS.length}`);
    console.log(`Total combinations: ${Object.keys(DEXES).length * PAIRS.length}`);
    console.log(`Min profit: ${MIN_PROFIT_ETH} ETH | Max gas: ${MAX_GAS_GWEI} gwei | Interval: ${INTERVAL_MS}ms\n`);

    setInterval(async () => {
        try {
            const { ok, gwei } = await isGasAcceptable(provider, MAX_GAS_GWEI);
            if (!ok) {
                console.log(`[GAS] ${gwei.toFixed(3)} gwei > max ${MAX_GAS_GWEI} — skipping scan`);
                return;
            }

            scanCount++;
            const [results, cexPrices] = await Promise.all([
                fetchAllV2Prices(DEXES, PAIRS, provider),
                getCexPrices(),
            ]);

            const successCount   = results.filter(r => r.price !== null).length;
            const opportunities  = findOpportunities(results, cexPrices, MIN_PROFIT_ETH);
            const ts = new Date().toISOString().slice(11, 19);
            const uptime = Math.floor((Date.now() - startTime) / 60_000);

            if (opportunities.length === 0) {
                console.log(
                    `[${ts}] Scan #${scanCount} | ${successCount}/${results.length} prices | ` +
                    `Gas: ${gwei.toFixed(3)} gwei | Uptime: ${uptime}m | No opportunities`
                );
                return;
            }

            console.log(`\n[${ts}] Scan #${scanCount} | ${successCount}/${results.length} prices | Gas: ${gwei.toFixed(3)} gwei`);
            for (const opp of opportunities) {
                console.log(
                    `  OPPORTUNITY | ${opp.pair.name} | ` +
                    `Buy: ${opp.buyDex} → Sell: ${opp.sellDex} | ` +
                    `Spread: ${opp.spreadPct.toFixed(4)}% | Profit: ${opp.netProfit.toFixed(6)} ETH`
                );
            }
            console.log();
        } catch (err) {
            console.error(`[ERROR] ${err.message}`);
        }
    }, INTERVAL_MS);
}

main().catch(err => { console.error(err); process.exit(1); });
