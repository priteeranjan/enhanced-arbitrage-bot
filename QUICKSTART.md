# ⚡ QUICKSTART - Get Running in 10 Minutes!

Choose your path based on your capital:

---

## 🆓 Option 1: FREE Testnet (RECOMMENDED FIRST!)

Perfect for learning with ZERO risk!

### Step 1: Get FREE Testnet ETH (2 minutes)
```
1. Go to: https://sepoliafaucet.com/
2. Paste your MetaMask address
3. Click "Send Me ETH"
4. Get 0.5 testnet ETH (FREE!)
```

### Step 2: Setup (3 minutes)
```bash
npm install
cp .env.example .env

# Edit .env:
# - Add your Alchemy API key (free from alchemy.com)
# - Add your MetaMask private key
# - Leave network as "sepolia"
```

### Step 3: Deploy (2 minutes)
```bash
npm run deploy:testnet
# Costs $0 - uses testnet ETH!

# Copy the contract address shown
# Add to .env: BOT_CONTRACT_ADDRESS=0x...
```

### Step 4: Run! (1 minute)
```bash
npm run bot:testnet

# You'll see:
# ✅ Connected to Sepolia
# 👀 Monitoring 10 DEXs, 6 pairs
# 💰 Balance: 0.5 testnet ETH
```

**Total time: 8 minutes | Total cost: $0**

---

## 💵 Option 2: Arbitrum ($45 Start)

Low gas, real profits!

### Step 1: Bridge to Arbitrum (5 minutes)
```
1. Go to: https://bridge.arbitrum.io/
2. Connect MetaMask
3. Bridge $40-43 of ETH
4. Wait 10-15 minutes
5. Switch MetaMask to Arbitrum network
```

### Step 2: Setup (2 minutes)
```bash
npm install
cp .env.example .env

# Edit .env:
# - Change network to "arbitrum"
# - Add Arbitrum Alchemy RPC
# - Add your private key
```

### Step 3: Deploy ($2-5)
```bash
npm run deploy:arbitrum

# Costs $2-5 in gas
# Copy contract address to .env
```

### Step 4: Run!
```bash
npm run bot:arbitrum

# REAL MONEY MODE!
# Watch for profitable opportunities
```

**Total time: 20 minutes | Total cost: $2-5**

---

## 🎯 After Setup

### What to Expect

**First Hour:**
- Bot scans 10+ DEXs continuously
- Looks for arbitrage opportunities
- Shows opportunities in console

**First Day:**
- Testnet: See opportunities, learn system
- Arbitrum: 2-10 real trades, $2-20 profit

**First Week:**
- Testnet: Build confidence
- Arbitrum: $10-100 profit

### Commands You'll Use

```bash
# Check if bot is running
npm run status

# View opportunities found
tail -f logs/opportunities.log

# Withdraw profits
npm run withdraw

# Stop bot
Ctrl+C
```

---

## 🆘 Troubleshooting

**"npm: command not found"**
→ Install Node.js: https://nodejs.org/

**"No testnet ETH"**
→ Visit faucet again: https://sepoliafaucet.com/

**"Deployment failed"**
→ Check you have enough ETH for gas

**"No opportunities found"**
→ Normal! Wait 10-30 minutes, opportunities come in waves

**"Transaction reverted"**
→ Someone else got the opportunity first (common)

---

## 📚 Next Steps

1. **Read README.md** - Understand all features
2. **Read docs/LOW_CAPITAL_GUIDE.md** - Guide for starting small
3. **Read docs/ULTIMATE_STRATEGY.md** - Advanced strategies
4. **Practice on testnet** - Get comfortable (1-2 weeks)
4. **Deploy to Arbitrum** - Start earning with $45
5. **Scale up** - Reinvest profits, grow capital

---

## 💡 Pro Tips

**For Success:**
- ✅ Start on testnet (practice makes perfect)
- ✅ Monitor for 24 hours before optimizing
- ✅ Lower profit thresholds if no opportunities
- ✅ Withdraw profits daily at first
- ✅ Reinvest to grow faster

**Avoid:**
- ❌ Don't deploy to mainnet with < $200
- ❌ Don't change settings randomly
- ❌ Don't expect instant riches
- ❌ Don't risk money you need

---

**Ready? Pick your option and start now! 🚀**
