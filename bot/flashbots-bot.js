// Flashbots Arbitrage Bot — private transaction bundles via Flashbots relay
// Bundles either execute atomically or are not included; zero gas consumed on failure.
//
// NOTE: Arbitrum uses a centralized sequencer — traditional Flashbots mempool protection
// does not apply. This bot uses ethers v6 transaction signing and bundle simulation,
// which works on Ethereum mainnet. For Arbitrum, the primary value is zero-gas reverts
// via private RPC submission if your RPC provider supports it (e.g. Alchemy private txs).

const ethers = require('ethers');
const { FlashbotsBundleProvider } = require('@flashbots/ethers-provider-bundle');
require('dotenv').config();
const { fetchAllV2Prices }  = require('./lib/prices');
const { isGasAcceptable }   = require('./lib/gas');
const { findOpportunities, encodeArbitrageParams } = require('./lib/opportunities');
const { getCexPrices }      = require('./cex-feed');

const DEXES = {
    SushiSwap: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    Camelot:   '0xc873fEcbd354f5A56E00E710B90EF4201db2448d',
    TraderJoe: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30',
};

const PAIRS = [
    { name: 'WETH/USDC', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/USDT', tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
    { name: 'WETH/ARB',  tokenIn: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', tokenOut: '0x912CE59144191C1204E64559FE8253a0e49E6548', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 18 },
    { name: 'ARB/USDC',  tokenIn: '0x912CE59144191C1204E64559FE8253a0e49E6548', tokenOut: '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', amountIn: ethers.parseEther('1'), tokenInDecimals: 18, tokenOutDecimals: 6  },
];

const BOT_ABI = ['function executeArbitrage(address asset, uint256 amount, bytes calldata params) external'];
const FLASHBOTS_RELAY = 'https://relay.flashbots.net';

const MIN_PROFIT_ETH = parseFloat(process.env.MIN_PROFIT_ETH  || '0.01');
const MAX_GAS_GWEI   = parseFloat(process.env.MAX_GAS_GWEI    || '0.5');
const LOAN_AMOUNT    = ethers.parseEther(process.env.LOAN_AMOUNT_ETH || '10');
const INTERVAL_MS    = parseInt(process.env.CHECK_INTERVAL    || '5000');

let flashbotsProvider = null;
let executing         = false;
const stats           = { scans: 0, found: 0, submitted: 0, included: 0, skipped: 0 };

async function initFlashbots(provider, wallet) {
    // Auth signer is used for reputation — can be any wallet, doesn't hold funds
    const authSigner = ethers.Wallet.createRandom();
    flashbotsProvider = await FlashbotsBundleProvider.create(provider, authSigner, FLASHBOTS_RELAY);
    console.log('Flashbots relay connected');
}

async function executeWithFlashbots(opp, wallet, provider) {
    executing = true;
    stats.submitted++;

    try {
        const params = encodeArbitrageParams(
            opp.pair.tokenIn,
            opp.pair.tokenOut,
            opp.buyRouter,
            opp.sellRouter,
            MIN_PROFIT_ETH,
            120,
        );

        const botContract = new ethers.Contract(process.env.BOT_CONTRACT_ADDRESS, BOT_ABI, wallet);
        const feeData     = await provider.getFeeData();

        const populatedTx = await botContract.executeArbitrage.populateTransaction(
            opp.pair.tokenIn, LOAN_AMOUNT, params
        );
        populatedTx.gasLimit  = 500_000n;
        populatedTx.maxFeePerGas         = feeData.maxFeePerGas;
        populatedTx.maxPriorityFeePerGas = feeData.maxPriorityFeePerGas;
        populatedTx.nonce = await provider.getTransactionCount(wallet.address);
        populatedTx.chainId = (await provider.getNetwork()).chainId;
        populatedTx.type = 2;

        const signedTx   = await wallet.signTransaction(populatedTx);
        const bundle     = [{ signedTransaction: signedTx }];
        const targetBlock = (await provider.getBlockNumber()) + 1;

        console.log(`[FB] Simulating bundle for block ${targetBlock}...`);
        const sim = await flashbotsProvider.simulate(bundle, targetBlock);

        if ('error' in sim) {
            stats.skipped++;
            console.log(`[FB] Simulation failed (zero gas cost): ${sim.error.message}`);
            return;
        }

        const gasUsed  = sim.results[0]?.gasUsed ?? 0n;
        const gasFees  = sim.results[0]?.gasFees ?? 0n;
        console.log(`[FB] Simulation ok | Gas: ${gasUsed} | Fee: ${ethers.formatEther(gasFees)} ETH`);

        console.log(`[FB] Submitting bundle to relay...`);
        const submission = await flashbotsProvider.sendBundle(bundle, targetBlock);
        const resolution = await submission.wait();

        if (resolution === 0) {
            stats.included++;
            console.log(`[FB] Bundle included in block ${targetBlock}`);
        } else {
            stats.skipped++;
            console.log(`[FB] Bundle not included (zero gas cost) — try again next block`);
        }
    } catch (err) {
        console.log(`[FB] Error: ${err.message}`);
    } finally {
        executing = false;
    }
}

async function main() {
    if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) {
        console.error('RPC_URL and PRIVATE_KEY must be set in .env');
        process.exit(1);
    }
    if (!process.env.BOT_CONTRACT_ADDRESS) {
        console.error('BOT_CONTRACT_ADDRESS must be set in .env');
        process.exit(1);
    }

    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const wallet   = new ethers.Wallet(process.env.PRIVATE_KEY, provider);

    await initFlashbots(provider, wallet);

    const block   = await provider.getBlockNumber();
    const balance = await provider.getBalance(wallet.address);

    console.log('\nFlashbots Arbitrage Bot');
    console.log(`Block: ${block} | Wallet: ${wallet.address}`);
    console.log(`Balance: ${ethers.formatEther(balance)} ETH`);
    console.log(`Contract: ${process.env.BOT_CONTRACT_ADDRESS}\n`);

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

            const opps = findOpportunities(results, cexPrices, MIN_PROFIT_ETH);
            const ts   = new Date().toISOString().slice(11, 19);

            if (opps.length === 0) {
                console.log(`[${ts}] Scan #${stats.scans} | No opportunities`);
                return;
            }

            const best = opps[0];
            stats.found++;
            console.log(`\n[${ts}] OPPORTUNITY | ${best.pair.name} | ${best.buyDex} → ${best.sellDex} | ${best.netProfit.toFixed(6)} ETH`);
            await executeWithFlashbots(best, wallet, provider);
            console.log(`[STATS] Scans: ${stats.scans} | Found: ${stats.found} | Submitted: ${stats.submitted} | Included: ${stats.included}`);
        } catch (err) {
            console.error(`[ERROR] ${err.message}`);
        }
    }, INTERVAL_MS);
}

main().catch(err => { console.error(err); process.exit(1); });
