const hre = require("hardhat");

async function main() {
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("  ARBITRUM DEPLOYMENT ($2-5)");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

    const [deployer] = await hre.ethers.getSigners();
    
    console.log("Deploying with account:", deployer.address);
    const balance = await hre.ethers.provider.getBalance(deployer.address);
    console.log("Account balance:", hre.ethers.formatEther(balance), "ETH\n");

    if (balance < hre.ethers.parseEther("0.01")) {
        console.log("❌ Need at least 0.01 ETH on Arbitrum!");
        console.log("Bridge ETH to Arbitrum: https://bridge.arbitrum.io/\n");
        process.exit(1);
    }

    // Aave V3 Pool Address Provider (Arbitrum)
    const AAVE_PROVIDER = "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb";

    console.log("Deploying ArbitrumFlashLoanBot...");
    
    const Bot = await hre.ethers.getContractFactory("ArbitrumFlashLoanBot");
    const bot = await Bot.deploy(AAVE_PROVIDER);

    await bot.waitForDeployment();
    const address = await bot.getAddress();

    console.log("✅ Bot deployed to:", address);
    
    const deployTx = bot.deploymentTransaction();
    const receipt = await deployTx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    
    console.log("Gas used:", receipt.gasUsed.toString());
    console.log("Gas cost:", hre.ethers.formatEther(gasCost), "ETH");
    console.log("USD cost: ~$", (parseFloat(hre.ethers.formatEther(gasCost)) * 2000).toFixed(2));

    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("  SUCCESS!");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("Contract:", address);
    console.log("Network: Arbitrum Mainnet");
    console.log("\n📝 Next Steps:");
    console.log("1. Add to .env:");
    console.log(`   BOT_CONTRACT_ADDRESS=${address}`);
    console.log("\n2. Run the bot:");
    console.log("   node bot.js");
    console.log("\n3. Start earning! 💰");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
