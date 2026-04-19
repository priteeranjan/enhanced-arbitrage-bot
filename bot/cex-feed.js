// CEX price feed — Binance public REST API (no API key required for ticker prices)
// Used to validate DEX prices and filter stale/illiquid pool data

const https = require('https');

// Maps internal pair names to Binance ticker symbols
const PAIR_TO_SYMBOL = {
    'WETH/USDC': 'ETHUSDT',
    'WETH/USDT': 'ETHUSDT',
    'WETH/DAI':  'ETHUSDT',
    'ARB/USDC':  'ARBUSDT',
    'ARB/USDT':  'ARBUSDT',
    'WETH/ARB':  null,        // derived: ETH/USDT ÷ ARB/USDT
    'USDC/USDT': null,        // stablecoin pair — CEX price ~1.000
};

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            let data = '';
            res.on('data', chunk => (data += chunk));
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(new Error(`JSON parse error: ${e.message}`)); }
            });
        }).on('error', reject);
    });
}

async function getSymbolPrice(symbol) {
    const data = await fetchJson(
        `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`
    );
    if (!data.price) throw new Error(`No price for ${symbol}`);
    return parseFloat(data.price);
}

// Returns { 'WETH/USDC': 1823.45, 'ARB/USDC': 1.23, ... }
// Pairs that cannot be fetched are omitted rather than erroring out
async function getCexPrices() {
    const symbols = [...new Set(Object.values(PAIR_TO_SYMBOL).filter(Boolean))];

    const raw = {};
    await Promise.all(
        symbols.map(async (sym) => {
            try { raw[sym] = await getSymbolPrice(sym); }
            catch { /* skip — exchange may be rate-limiting */ }
        })
    );

    const prices = {};
    for (const [pair, symbol] of Object.entries(PAIR_TO_SYMBOL)) {
        if (symbol === null) {
            if (pair === 'USDC/USDT') prices[pair] = 1.0;
            if (pair === 'WETH/ARB' && raw['ETHUSDT'] && raw['ARBUSDT']) {
                prices[pair] = raw['ETHUSDT'] / raw['ARBUSDT'];
            }
        } else if (raw[symbol]) {
            prices[pair] = raw[symbol];
        }
    }

    return prices;
}

// Returns true if dexPrice is within maxDeviationPct of the CEX price
// Returns true (no filter) if CEX price is unavailable for the pair
function isSaneVsCex(pair, dexPrice, cexPrices, maxDeviationPct = 2.0) {
    const cex = cexPrices[pair];
    if (!cex || cex === 0) return true;
    const deviation = Math.abs(dexPrice - cex) / cex * 100;
    return deviation <= maxDeviationPct;
}

module.exports = { getCexPrices, isSaneVsCex };
