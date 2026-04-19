const hre = require("hardhat");

async function main() {
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("  ArbitrumFlashLoanBot Deployment");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

    const [deployer] = await hre.ethers.getSigners();

    console.log("Deploying with account:", deployer.address);
    const balance = await hre.ethers.provider.getBalance(deployer.address);
    console.log("Account balance:", hre.ethers.formatEther(balance), "ETH\n");

    if (balance < hre.ethers.parseEther("0.01")) {
        console.error("Insufficient balance — need at least 0.01 ETH for deployment gas.");
        console.error("Bridge ETH to Arbitrum: https://bridge.arbitrum.io/");
        process.exit(1);
    }

    // Aave V3 Pool Address Provider — Arbitrum One
    const AAVE_PROVIDER = "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb";

    console.log("Deploying ArbitrumFlashLoanBot...");

    const Bot = await hre.ethers.getContractFactory("ArbitrumFlashLoanBot");
    const bot = await Bot.deploy(AAVE_PROVIDER);

    await bot.waitForDeployment();
    const address = await bot.getAddress();

    const deployTx = bot.deploymentTransaction();
    const receipt  = await deployTx.wait();
    const gasCost  = receipt.gasUsed * receipt.gasPrice;

    console.log("\nDeployed:", address);
    console.log("Gas used:", receipt.gasUsed.toString());
    console.log("Gas cost:", hre.ethers.formatEther(gasCost), "ETH");

    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("  Next Steps");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`1. Add to .env:\n   BOT_CONTRACT_ADDRESS=${address}`);
    console.log("2. Verify on Arbiscan:");
    console.log(`   npx hardhat verify --network arbitrum ${address} ${AAVE_PROVIDER}`);
    console.log("3. Start the bot:");
    console.log("   npm run bot:arbitrum");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
