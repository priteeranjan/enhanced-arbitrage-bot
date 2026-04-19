// Cross-Chain Arbitrage Scanner
// Compares WETH/USDC prices across Arbitrum, Optimism, and Polygon.
// Flags spreads that exceed estimated bridge cost.
//
// NOTE: Cross-chain execution requires a bridge (Stargate, Across, Hop).
//       This scanner detects the signal; bridging must be handled separately.
//       Bridge finality is minutes → only persistent, large spreads are actionable.

const ethers = require('ethers');
require('dotenv').config();

// Estimated total bridge cost including destination gas (conservative)
const BRIDGE_FEE_PCT = 0.15; // 0.15% — Stargate ~0.06% + slippage + dest gas

// Minimum net spread (after bridge fee) to flag as opportunity
const MIN_NET_SPREAD_PCT = 0.2;

const CHAINS = {
    arbitrum: {
        rpcEnv: 'RPC_URL',                // reuse main RPC
        weth:   '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
        usdc:   '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8',
        router: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506', // SushiSwap V2
    },
    optimism: {
        rpcEnv: 'OP_RPC_URL',
        weth:   '0x4200000000000000000000000000000000000006',
        usdc:   '0x7F5c764cBc14f9669B88837ca1490cCa17c31607',
        router: '0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2', // Uniswap V3 SwapRouter (OP)
    },
    polygon: {
        rpcEnv: 'POLY_RPC_URL',
        weth:   '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619',
        usdc:   '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
        router: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506', // SushiSwap V2
    },
};

const V2_ABI = [
    'function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts)',
];

const AMOUNT_IN = ethers.parseEther('1'); // 1 WETH

async function getChainPrice(chainName, config, providers) {
    const provider = providers[chainName];
    if (!provider) return null;

    try {
        const router = new ethers.Contract(config.router, V2_ABI, provider);
        const amounts = await router.getAmountsOut(AMOUNT_IN, [config.weth, config.usdc]);
        // USDC is 6 decimals on all three chains
        return parseFloat(ethers.formatUnits(amounts[1], 6));
    } catch {
        return null;
    }
}

async function scan(providers) {
    const priceResults = await Promise.all(
        Object.entries(CHAINS).map(async ([name, cfg]) => ({
            chain: name,
            price: await getChainPrice(name, cfg, providers),
        }))
    );

    const valid = priceResults.filter(r => r.price !== null);
    if (valid.length < 2) {
        return { prices: priceResults, opportunities: [] };
    }

    const opportunities = [];

    for (let i = 0; i < valid.length; i++) {
        for (let j = i + 1; j < valid.length; j++) {
            const a = valid[i];
            const b = valid[j];
            const low  = a.price < b.price ? a : b;
            const high = a.price < b.price ? b : a;

            const grossSpread = (high.price - low.price) / low.price * 100;
            const netSpread   = grossSpread - BRIDGE_FEE_PCT;

            if (netSpread >= MIN_NET_SPREAD_PCT) {
                opportunities.push({
                    buyChain:    low.chain,
                    sellChain:   high.chain,
                    buyPrice:    low.price.toFixed(2),
                    sellPrice:   high.price.toFixed(2),
                    grossSpread: grossSpread.toFixed(3) + '%',
                    netSpread:   netSpread.toFixed(3) + '%',
                    bridge:      'Stargate / Across / Hop',
                });
            }
        }
    }

    return { prices: priceResults, opportunities };
}

async function main() {
    // Build providers — skip chains with no RPC configured
    const providers = {};
    for (const [name, cfg] of Object.entries(CHAINS)) {
        const rpcUrl = process.env[cfg.rpcEnv];
        if (rpcUrl) {
            providers[name] = new ethers.JsonRpcProvider(rpcUrl);
        } else {
            console.log(`[SKIP] ${name}: ${cfg.rpcEnv} not set in .env`);
        }
    }

    const activeChains = Object.keys(providers);
    if (activeChains.length < 2) {
        console.error('At least 2 chain RPC URLs required. Set OP_RPC_URL and/or POLY_RPC_URL in .env.');
        process.exit(1);
    }

    const interval = parseInt(process.env.CHECK_INTERVAL || '15000');

    console.log('Cross-Chain Arbitrage Scanner');
    console.log(`Active chains : ${activeChains.join(', ')}`);
    console.log(`Bridge cost   : ~${BRIDGE_FEE_PCT}%`);
    console.log(`Min net spread: ${MIN_NET_SPREAD_PCT}%`);
    console.log(`Interval      : ${interval / 1000}s\n`);

    const run = async () => {
        const ts = new Date().toISOString().slice(11, 19);
        try {
            const { prices, opportunities } = await scan(providers);

            const priceStr = prices
                .map(r => `${r.chain}: ${r.price !== null ? '$' + r.price.toFixed(2) : 'err'}`)
                .join(' | ');

            console.log(`[${ts}] WETH/USDC — ${priceStr}`);

            if (opportunities.length > 0) {
                for (const opp of opportunities) {
                    console.log(`\n  CROSS-CHAIN OPPORTUNITY`);
                    console.log(`  Buy  : ${opp.buyChain}  @ $${opp.buyPrice}`);
                    console.log(`  Sell : ${opp.sellChain} @ $${opp.sellPrice}`);
                    console.log(`  Net spread after bridge fee: ${opp.netSpread}`);
                    console.log(`  Bridge: ${opp.bridge}`);
                    console.log(`  NOTE: bridge latency is minutes; verify spread persists before executing`);
                }
            }
        } catch (err) {
            console.error(`[${ts}] ERROR: ${err.message}`);
        }
    };

    await run();
    setInterval(run, interval);
}

main();
