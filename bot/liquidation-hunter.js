// Liquidation Hunter — Aave V3 on Arbitrum
// Scans borrower positions for health factor < 1.0 and executes liquidations.
// Liquidator repays debt and receives collateral + bonus (5-15% depending on asset).
//
// Borrower discovery: pass WATCH_ADDRESSES in .env (comma-separated), or index
// Aave V3 Borrow events — see the cast command printed on startup.

const ethers = require('ethers');
require('dotenv').config();
const { getCexPrices } = require('./cex-feed');

// ── Addresses ─────────────────────────────────────────────────────────────────
const AAVE_POOL          = '0x794a61358D6845594F94dc1DB02A252b5b4814aD';
const AAVE_DATA_PROVIDER = '0x69FA688f1Dc47d4B5d8029D5a35FB7a548310654';

const POOL_ABI = [
    'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
    'function liquidationCall(address collateralAsset, address debtAsset, address user, uint256 debtToCover, bool receiveAToken) external',
];

const DATA_PROVIDER_ABI = [
    'function getAllReservesTokens() view returns (tuple(string symbol, address tokenAddress)[])',
    'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
];

const ERC20_ABI = [
    'function approve(address spender, uint256 amount) external returns (bool)',
    'function balanceOf(address account) view returns (uint256)',
    'function decimals() view returns (uint8)',
];

const LIQUIDATION_BONUS = 0.05; // Aave V3 default 5%; varies by asset
const MIN_PROFIT_ETH    = parseFloat(process.env.MIN_PROFIT_ETH || '0.01');
const INTERVAL_MS       = parseInt(process.env.CHECK_INTERVAL   || '10000');

// ── Liquidation Hunter ────────────────────────────────────────────────────────

class LiquidationHunter {
    constructor(provider, wallet) {
        this.provider     = provider;
        this.wallet       = wallet;
        this.pool         = new ethers.Contract(AAVE_POOL, POOL_ABI, wallet);
        this.dataProvider = new ethers.Contract(AAVE_DATA_PROVIDER, DATA_PROVIDER_ABI, provider);
        this.reserves     = null;
    }

    async loadReserves() {
        if (this.reserves) return;
        const tokens  = await this.dataProvider.getAllReservesTokens();
        this.reserves = tokens.map(t => ({ symbol: t.symbol, address: t.tokenAddress }));
        console.log(`Loaded ${this.reserves.length} Aave V3 reserve tokens`);
    }

    async getAccountData(userAddress) {
        const data = await this.pool.getUserAccountData(userAddress);
        return {
            totalCollateralBase: data.totalCollateralBase, // in USD with 8 decimals
            totalDebtBase:       data.totalDebtBase,
            healthFactor:        data.healthFactor,        // 1e18 = HF of 1.0
            hfHuman:             parseFloat(ethers.formatUnits(data.healthFactor, 18)),
        };
    }

    // Find the largest debt position for a user across all reserves
    async findLargestDebt(userAddress) {
        await this.loadReserves();

        let largest = { asset: null, symbol: null, amount: 0n };

        await Promise.all(this.reserves.map(async (reserve) => {
            try {
                const data = await this.dataProvider.getUserReserveData(reserve.address, userAddress);
                const totalDebt = data.currentStableDebt + data.currentVariableDebt;
                if (totalDebt > largest.amount) {
                    largest = { asset: reserve.address, symbol: reserve.symbol, amount: totalDebt };
                }
            } catch { /* skip — reserve may not support this user */ }
        }));

        return largest;
    }

    // Find the largest collateral position for a user across all reserves
    async findLargestCollateral(userAddress) {
        await this.loadReserves();

        let largest = { asset: null, symbol: null, amount: 0n };

        await Promise.all(this.reserves.map(async (reserve) => {
            try {
                const data = await this.dataProvider.getUserReserveData(reserve.address, userAddress);
                if (data.usageAsCollateralEnabled && data.currentATokenBalance > largest.amount) {
                    largest = { asset: reserve.address, symbol: reserve.symbol, amount: data.currentATokenBalance };
                }
            } catch { /* skip */ }
        }));

        return largest;
    }

    // Estimate profit in ETH from liquidating half the debt (Aave allows max 50% per liquidation)
    async estimateProfit(debtAmountBase, ethPriceUsd) {
        // debtAmountBase is in USD with 8 decimals
        const debtUsd  = Number(ethers.formatUnits(debtAmountBase / 2n, 8)); // half = max liquidatable
        const bonusUsd = debtUsd * LIQUIDATION_BONUS;
        return bonusUsd / ethPriceUsd;
    }

    async executeLiquidation(userAddress, collateralAsset, debtAsset, debtToCover) {
        // Approve pool to spend debt asset (must hold debt tokens in wallet)
        const token     = new ethers.Contract(debtAsset, ERC20_ABI, this.wallet);
        const approveTx = await token.approve(AAVE_POOL, debtToCover);
        await approveTx.wait();
        console.log(`[LIQ] Approved debt token spend`);

        // Execute liquidation — receive underlying collateral (not aToken)
        const tx = await this.pool.liquidationCall(
            collateralAsset,
            debtAsset,
            userAddress,
            debtToCover,
            false, // receiveAToken = false
            { gasLimit: 400_000 }
        );
        console.log(`[LIQ] Submitted: ${tx.hash}`);
        const receipt = await tx.wait();
        console.log(`[LIQ] Block ${receipt.blockNumber} | Status: ${receipt.status === 1 ? 'success' : 'reverted'}`);
        return receipt;
    }

    async scanAndExecute(addresses, ethPriceUsd) {
        const results = [];

        await Promise.all(addresses.map(async (addr) => {
            try {
                const acct = await this.getAccountData(addr);
                if (acct.hfHuman >= 1.05) return; // healthy — skip

                const debtUsd = Number(ethers.formatUnits(acct.totalDebtBase, 8));
                const collUsd = Number(ethers.formatUnits(acct.totalCollateralBase, 8));
                const liquidatable = acct.hfHuman < 1.0;

                let profitEth = 0;
                if (liquidatable && acct.totalDebtBase > 0n) {
                    profitEth = await this.estimateProfit(acct.totalDebtBase, ethPriceUsd);
                }

                results.push({
                    address: addr,
                    hf: acct.hfHuman.toFixed(4),
                    debtUsd: debtUsd.toFixed(2),
                    collUsd: collUsd.toFixed(2),
                    liquidatable,
                    profitEth,
                    profitable: liquidatable && profitEth >= MIN_PROFIT_ETH,
                });
            } catch (err) {
                console.log(`[LIQ] Skip ${addr}: ${err.message}`);
            }
        }));

        for (const r of results) {
            const tag = r.liquidatable ? (r.profitable ? 'EXECUTE' : 'UNPROFITABLE') : 'WATCH';
            console.log(
                `[${tag}] ${r.address} | HF: ${r.hf} | Debt: $${r.debtUsd} | Coll: $${r.collUsd}` +
                (r.liquidatable ? ` | Est. profit: ${r.profitEth.toFixed(6)} ETH` : '')
            );

            if (r.profitable) {
                try {
                    const [debt, coll] = await Promise.all([
                        this.findLargestDebt(r.address),
                        this.findLargestCollateral(r.address),
                    ]);

                    if (!debt.asset || !coll.asset) {
                        console.log(`[LIQ] Could not identify debt/collateral assets for ${r.address}`);
                        continue;
                    }

                    const debtToCover = debt.amount / 2n; // max 50% per Aave V3 rules
                    console.log(`[LIQ] Liquidating: debt=${debt.symbol} collateral=${coll.symbol} amount=${ethers.formatUnits(debtToCover, 18)}`);
                    await this.executeLiquidation(r.address, coll.asset, debt.asset, debtToCover);
                } catch (err) {
                    console.log(`[LIQ] Execution failed: ${err.reason ?? err.message}`);
                }
            }
        }

        return results;
    }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
    if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) {
        console.error('RPC_URL and PRIVATE_KEY must be set in .env');
        process.exit(1);
    }

    const watchList = (process.env.WATCH_ADDRESSES || '')
        .split(',')
        .map(a => a.trim())
        .filter(a => ethers.isAddress(a));

    if (watchList.length === 0) {
        console.log('No addresses to watch. Set WATCH_ADDRESSES in .env (comma-separated).');
        console.log('\nDiscover borrowers by indexing Aave V3 Borrow events:');
        console.log(`  cast logs \\`);
        console.log(`    --address ${AAVE_POOL} \\`);
        console.log(`    --from-block 0 \\`);
        console.log(`    --sig "Borrow(address,address,address,uint256,uint8,uint256,uint16)" \\`);
        console.log(`    --rpc-url $RPC_URL`);
        process.exit(0);
    }

    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const wallet   = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
    const hunter   = new LiquidationHunter(provider, wallet);

    console.log('Liquidation Hunter — Aave V3 Arbitrum');
    console.log(`Watching: ${watchList.length} addresses`);
    console.log(`Min profit: ${MIN_PROFIT_ETH} ETH | Interval: ${INTERVAL_MS / 1000}s\n`);

    const run = async () => {
        const ts = new Date().toISOString().slice(11, 19);
        try {
            // Get live ETH price for profit estimation
            const cexPrices = await getCexPrices();
            const ethPrice  = cexPrices['WETH/USDC'] ?? 1700;

            console.log(`[${ts}] Scanning ${watchList.length} positions | ETH: $${ethPrice.toFixed(0)}`);
            await hunter.scanAndExecute(watchList, ethPrice);
        } catch (err) {
            console.error(`[${ts}] ERROR: ${err.message}`);
        }
    };

    await run();
    setInterval(run, INTERVAL_MS);
}

main();
