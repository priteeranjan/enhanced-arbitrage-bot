// Shared on-chain price fetching utilities
// All contract instances are cached to avoid repeated construction overhead

const ethers = require('ethers');

const V2_ABI = [
    'function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts)',
    'function getAmountsIn(uint256 amountOut, address[] calldata path) external view returns (uint256[] memory amounts)',
];

const routerCache = new Map();

function getRouter(address, provider) {
    if (!routerCache.has(address)) {
        routerCache.set(address, new ethers.Contract(address, V2_ABI, provider));
    }
    return routerCache.get(address);
}

// Single V2 pair quote — returns null on any failure (pool missing, low liquidity, etc.)
async function getV2AmountOut(routerAddress, tokenIn, tokenOut, amountIn, provider) {
    try {
        const router = getRouter(routerAddress, provider);
        const amounts = await router.getAmountsOut(amountIn, [tokenIn, tokenOut]);
        return amounts[1];
    } catch {
        return null;
    }
}

// Multi-hop V2 quote (e.g. A → B → C → A for triangular arbitrage)
async function getV2MultiHopAmountOut(routerAddress, tokenPath, amountIn, provider) {
    try {
        const router = getRouter(routerAddress, provider);
        const amounts = await router.getAmountsOut(amountIn, tokenPath);
        return amounts[amounts.length - 1];
    } catch {
        return null;
    }
}

// Fetch all DEX/pair combinations concurrently
// dexes:  { dexName: routerAddress, ... }
// pairs:  [{ name, tokenIn, tokenOut, amountIn, tokenInDecimals, tokenOutDecimals }, ...]
// Returns [{ dex, pair, price: BigInt|null }, ...]
async function fetchAllV2Prices(dexes, pairs, provider) {
    const tasks = [];
    for (const [dexName, router] of Object.entries(dexes)) {
        for (const pair of pairs) {
            tasks.push(
                getV2AmountOut(router, pair.tokenIn, pair.tokenOut, pair.amountIn, provider)
                    .then(price => ({ dex: dexName, router, pair, price }))
            );
        }
    }
    return Promise.all(tasks);
}

module.exports = { getV2AmountOut, getV2MultiHopAmountOut, fetchAllV2Prices };
