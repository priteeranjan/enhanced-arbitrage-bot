// Shared opportunity detection logic — used by all scanner bots

const ethers = require('ethers');
const { isSaneVsCex } = require('../cex-feed');

const FLASH_FEE_PCT  = 0.0009; // Aave V3: 0.09%
const GAS_COST_ETH   = 0.0003; // ~$0.50 on Arbitrum at $1700/ETH
const MAX_SPREAD_PCT = 5.0;    // discard spreads above this — stale pool or bad data

// price_map entries: { dex, router, pair, price: BigInt|null }
// Returns sorted array of opportunities, best profit first
function findOpportunities(results, cexPrices, minProfitEth) {
    const byPair = {};
    for (const r of results) {
        if (r.price === null) continue;
        if (!byPair[r.pair.name]) byPair[r.pair.name] = [];
        byPair[r.pair.name].push(r);
    }

    const opportunities = [];

    for (const dexResults of Object.values(byPair)) {
        if (dexResults.length < 2) continue;

        const min = dexResults.reduce((a, b) => a.price < b.price ? a : b);
        const max = dexResults.reduce((a, b) => a.price > b.price ? a : b);

        if (min.price === 0n || min.dex === max.dex) continue;

        const spreadPct = Number(max.price - min.price) / Number(min.price) * 100;
        if (spreadPct > MAX_SPREAD_PCT) continue;

        const dexPriceHuman = Number(ethers.formatUnits(max.price, max.pair.tokenOutDecimals));
        if (!isSaneVsCex(max.pair.name, dexPriceHuman, cexPrices, 2.0)) continue;

        const amountInEth = Number(ethers.formatUnits(min.pair.amountIn, min.pair.tokenInDecimals));
        const netProfit   = amountInEth * (spreadPct / 100 - FLASH_FEE_PCT) - GAS_COST_ETH;

        if (netProfit >= minProfitEth) {
            opportunities.push({
                pair:        min.pair,
                buyDex:      min.dex,
                buyRouter:   min.router,
                sellDex:     max.dex,
                sellRouter:  max.router,
                spreadPct,
                netProfit,
            });
        }
    }

    return opportunities.sort((a, b) => b.netProfit - a.netProfit);
}

// ABI-encode ArbitrageParams to match ArbitrumFlashLoanBot.sol struct
function encodeArbitrageParams(tokenIn, tokenOut, dexBuy, dexSell, minProfit, deadlineSecs = 120) {
    return ethers.AbiCoder.defaultAbiCoder().encode(
        ['tuple(address tokenIn,address tokenOut,address dexBuy,address dexSell,uint256 minProfit,uint256 deadline)'],
        [[
            tokenIn,
            tokenOut,
            dexBuy,
            dexSell,
            typeof minProfit === 'bigint' ? minProfit : ethers.parseEther(minProfit.toString()),
            Math.floor(Date.now() / 1000) + deadlineSecs,
        ]]
    );
}

module.exports = { findOpportunities, encodeArbitrageParams };
