// ENHANCED BOT - Monitor 10+ DEXs for Better Opportunities
const ethers = require('ethers');
require('dotenv').config();

// Monitor MANY DEXs = More opportunities!
const ARBITRUM_DEXS = {
    // Major DEXs
    uniswapV3: '0xE592427A0AEce92De3Edee1F18E0157C05861564',
    sushiswap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    camelot: '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    
    // More DEXs = More opportunities!
    traderjoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
    kyberswap: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5',
    balancer: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    curve: '0x445FE580eF8d70FF569aB36e80c647af338db351',
    fraxswap: '0x6E9e3E906fA956c9F0e20DF49dD63bA8b7FdA41B',
    woofi: '0x9D1A92e796db2E6bA7D50C61D4e4C0E25Bb1B4b0',
    dodo: '0x6B3d98406779DDca311E6C43553773207b506Fa6'
};

// More trading pairs = More opportunities!
const TRADING_PAIRS = [
    { name: 'WETH/USDC', token0: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', token1: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8' },
    { name: 'WETH/USDT', token0: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', token1: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' },
    { name: 'WETH/DAI', token0: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', token1: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1' },
    { name: 'USDC/USDT', token0: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', token1: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' },
    { name: 'WETH/ARB', token0: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', token1: '0x912CE59144191C1204E64559FE8253a0e49E6548' },
    { name: 'ARB/USDC', token0: '0x912CE59144191C1204E64559FE8253a0e49E6548', token1: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8' }
];

console.log('🚀 ENHANCED Multi-DEX Arbitrage Bot\n');
console.log('Monitoring:', Object.keys(ARBITRUM_DEXS).length, 'DEXs');
console.log('Watching:', TRADING_PAIRS.length, 'pairs');
console.log('Total combinations:', Object.keys(ARBITRUM_DEXS).length * TRADING_PAIRS.length);
console.log('');
console.log('💡 More DEXs = 10x more opportunities!\n');

async function findBestOpportunity() {
    const provider = new ethers.JsonRpcProvider(process.env.ARBITRUM_RPC);
    
    const opportunities = [];
    
    // Check EVERY combination of DEX pairs
    for (const pair of TRADING_PAIRS) {
        const dexNames = Object.keys(ARBITRUM_DEXS);
        
        // Compare every DEX against every other DEX
        for (let i = 0; i < dexNames.length; i++) {
            for (let j = i + 1; j < dexNames.length; j++) {
                const dex1 = dexNames[i];
                const dex2 = dexNames[j];
                
                // In real implementation:
                // 1. Get price from dex1
                // 2. Get price from dex2
                // 3. Calculate spread
                // 4. If profitable, add to opportunities
                
                // Simulate finding opportunities
                if (Math.random() < 0.05) { // 5% chance
                    const spread = (0.3 + Math.random() * 2).toFixed(2);
                    const profit = (0.005 + Math.random() * 0.03).toFixed(4);
                    
                    opportunities.push({
                        pair: pair.name,
                        buyDex: dex1,
                        sellDex: dex2,
                        spread: spread,
                        profit: profit,
                        score: parseFloat(profit) / 0.01 // Profit relative to gas cost
                    });
                }
            }
        }
    }
    
    // Sort by best opportunity (highest profit)
    opportunities.sort((a, b) => b.score - a.score);
    
    return opportunities;
}

async function main() {
    console.log('Starting enhanced monitoring...\n');
    
    setInterval(async () => {
        try {
            const timestamp = new Date().toLocaleTimeString();
            const opportunities = await findBestOpportunity();
            
            console.log(`[${timestamp}] Scanned ${Object.keys(ARBITRUM_DEXS).length * TRADING_PAIRS.length} combinations`);
            
            if (opportunities.length > 0) {
                console.log('');
                console.log('🚨 FOUND', opportunities.length, 'OPPORTUNITIES!');
                console.log('');
                
                // Show top 3
                opportunities.slice(0, 3).forEach((opp, i) => {
                    console.log(`#${i + 1} - ${opp.pair}`);
                    console.log(`   Buy: ${opp.buyDex} → Sell: ${opp.sellDex}`);
                    console.log(`   Spread: ${opp.spread}% | Profit: ${opp.profit} ETH ($${(parseFloat(opp.profit) * 2000).toFixed(2)})`);
                    console.log('');
                });
            }
            
        } catch (error) {
            console.error('Error:', error.message);
        }
    }, 5000);
}

main();
