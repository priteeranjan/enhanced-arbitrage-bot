// Funding Rate Arbitrage Scanner
// Strategy: when perpetual futures funding rate diverges significantly from zero,
// take the opposite side on spot (via DEX) and the paying side on perp (via CEX).
// The position is delta-neutral; profit comes from funding payments, not price direction.

const https = require('https');
const ethers = require('ethers');
require('dotenv').config();

// Annualized funding rate threshold to flag an opportunity (in %)
// Binance pays funding every 8h (3x/day). 0.01%/8h = ~10.95% annualized.
const MIN_ANNUALIZED_RATE_PCT = 30; // only flag if >30% annualized

const TRACKED_SYMBOLS = ['ETHUSDT', 'ARBUSDT'];

// Map Binance perp symbol → Arbitrum DEX spot token address
const SYMBOL_TO_SPOT = {
    ETHUSDT: {
        name: 'WETH/USDC',
        tokenIn:  '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
        tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8',
        amountIn: ethers.parseEther('1'),
    },
    ARBUSDT: {
        name: 'ARB/USDC',
        tokenIn:  '0x912CE59144191C1204E64559FE8253a0e49E6548',
        tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8',
        amountIn: ethers.parseEther('1'),
    },
};

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            let data = '';
            res.on('data', c => (data += c));
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(e); }
            });
        }).on('error', reject);
    });
}

async function getFundingRates() {
    const data = await fetchJson('https://fapi.binance.com/fapi/v1/premiumIndex');
    return data
        .filter(r => TRACKED_SYMBOLS.includes(r.symbol))
        .map(r => ({
            symbol:      r.symbol,
            fundingRate: parseFloat(r.lastFundingRate),      // per 8h, e.g. 0.0001 = 0.01%
            markPrice:   parseFloat(r.markPrice),
            indexPrice:  parseFloat(r.indexPrice),
            premium:     parseFloat(r.markPrice) - parseFloat(r.indexPrice),
            nextFunding: new Date(parseInt(r.nextFundingTime)).toISOString(),
        }));
}

async function getDexSpotPrice(symbol, provider) {
    const spot = SYMBOL_TO_SPOT[symbol];
    if (!spot) return null;

    const V2_ABI = ['function getAmountsOut(uint256,address[]) view returns (uint256[])'];
    const SUSHISWAP = '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506';

    try {
        const router = new ethers.Contract(SUSHISWAP, V2_ABI, provider);
        const amounts = await router.getAmountsOut(spot.amountIn, [spot.tokenIn, spot.tokenOut]);
        return parseFloat(ethers.formatUnits(amounts[1], 6)); // USDC has 6 decimals
    } catch {
        return null;
    }
}

async function scan(provider) {
    const [rates, ...spotPrices] = await Promise.all([
        getFundingRates(),
        ...TRACKED_SYMBOLS.map(sym => getDexSpotPrice(sym, provider)),
    ]);

    const spotBySymbol = {};
    TRACKED_SYMBOLS.forEach((sym, i) => { spotBySymbol[sym] = spotPrices[i]; });

    const opportunities = [];

    for (const rate of rates) {
        // Annualized: fundingRate * 3 periods/day * 365 days * 100 = %
        const annualized = rate.fundingRate * 3 * 365 * 100;

        if (Math.abs(annualized) < MIN_ANNUALIZED_RATE_PCT) continue;

        const spotPrice  = spotBySymbol[rate.symbol];
        const basisPct   = spotPrice
            ? ((rate.markPrice - spotPrice) / spotPrice * 100).toFixed(3)
            : 'N/A';

        opportunities.push({
            symbol:      rate.symbol,
            fundingRate: (rate.fundingRate * 100).toFixed(4) + '%/8h',
            annualized:  annualized.toFixed(1) + '%/yr',
            direction:   rate.fundingRate > 0
                ? 'SHORT perp (collect funding) + LONG spot'
                : 'LONG perp (collect funding) + SHORT spot',
            markPrice:   rate.markPrice.toFixed(2),
            spotPrice:   spotPrice?.toFixed(2) ?? 'N/A',
            basisPct,
            nextFunding: rate.nextFunding,
        });
    }

    return opportunities;
}

async function main() {
    if (!process.env.RPC_URL) {
        console.error('RPC_URL not set in .env');
        process.exit(1);
    }

    const provider  = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const interval  = parseInt(process.env.CHECK_INTERVAL || '30000'); // funding changes every 8h; 30s is fine

    console.log('Funding Rate Arbitrage Scanner');
    console.log(`Minimum annualized rate: ${MIN_ANNUALIZED_RATE_PCT}%`);
    console.log(`Scan interval: ${interval / 1000}s\n`);

    const run = async () => {
        try {
            const opps = await scan(provider);
            const ts = new Date().toISOString().slice(11, 19);

            if (opps.length === 0) {
                console.log(`[${ts}] No funding rate opportunities above ${MIN_ANNUALIZED_RATE_PCT}% annualized`);
                return;
            }

            for (const opp of opps) {
                console.log(`\n[${ts}] FUNDING OPPORTUNITY`);
                console.log(`  Symbol    : ${opp.symbol}`);
                console.log(`  Rate      : ${opp.fundingRate} (${opp.annualized})`);
                console.log(`  Strategy  : ${opp.direction}`);
                console.log(`  Mark/Spot : $${opp.markPrice} / $${opp.spotPrice} (basis: ${opp.basisPct}%)`);
                console.log(`  Next fund : ${opp.nextFunding}`);
                console.log(`  NOTE: CEX leg requires manual execution or API key integration`);
            }
        } catch (err) {
            console.error(`[ERROR] ${err.message}`);
        }
    };

    await run();
    setInterval(run, interval);
}

main();
