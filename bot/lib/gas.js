// Shared gas price utilities

const ethers = require('ethers');

async function getGasGwei(provider) {
    const feeData = await provider.getFeeData();
    return parseFloat(ethers.formatUnits(feeData.gasPrice ?? 0n, 'gwei'));
}

// Returns { ok: bool, gwei: number }
// ok = true means gas is within the configured cap
// Fails open (ok = true) if the RPC call errors — don't block trading on a fee fetch failure
async function isGasAcceptable(provider, maxGasGwei) {
    try {
        const gwei = await getGasGwei(provider);
        return { ok: gwei <= maxGasGwei, gwei };
    } catch {
        return { ok: true, gwei: 0 };
    }
}

module.exports = { getGasGwei, isGasAcceptable };
