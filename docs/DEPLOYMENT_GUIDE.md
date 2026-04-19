# Deployment Guide

Network configuration, parameter reference, and deployment procedures for the Enhanced Flash Loan Arbitrage Bot.

---

## Network Selection

### Arbitrum Sepolia (Testnet)

Use testnet to validate your deployment pipeline and strategy logic with no financial exposure.

| Property | Value |
|---|---|
| Chain ID | 421614 |
| RPC | `https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY` |
| Faucets | https://sepoliafaucet.com · https://sepolia-faucet.pk910.de |
| Deploy command | `npm run deploy:testnet` |

---

### Arbitrum One (Mainnet)

Arbitrum's optimistic rollup offers gas costs significantly lower than Ethereum mainnet (~$0.10–0.50 per transaction), making it the preferred network for high-frequency scanning strategies.

| Property | Value |
|---|---|
| Chain ID | 42161 |
| RPC | `https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY` |
| Bridge | https://bridge.arbitrum.io |
| Deploy command | `npm run deploy:arbitrum` |

Recommended starting parameters for Arbitrum:

```env
MAX_GAS_GWEI=0.5
MIN_PROFIT_ETH=0.01
LOAN_AMOUNT_ETH=10
```

---

### Ethereum Mainnet

Higher gas costs require proportionally larger loan amounts and profit thresholds to maintain viability.

| Property | Value |
|---|---|
| Chain ID | 1 |
| RPC | `https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY` |

Recommended starting parameters for Ethereum mainnet:

```env
MAX_GAS_GWEI=30
MIN_PROFIT_ETH=0.05
LOAN_AMOUNT_ETH=50
```

---

## Configuration Parameters

### `MIN_PROFIT_ETH`

Minimum net profit (after flash loan fee and gas) required to execute a trade.

- Too low: executes trades that net a loss after gas
- Too high: misses valid opportunities

Calibration approach: run in monitoring-only mode for 24–48 hours, collect the spread distribution, and set the threshold above the noise floor.

---

### `LOAN_AMOUNT_ETH`

Flash loan principal. Aave V3 provides capital atomically within the transaction — the wallet does not need to hold the loan amount. However, larger loans amplify both profit and exposure to price impact. Size according to the liquidity depth of your target pairs; exceeding pool depth will incur slippage that erodes or eliminates profit.

---

### `MAX_GAS_GWEI`

Hard cap on gas price. Prevents execution during network congestion spikes that would push gas cost above the profit margin.

---

### `CHECK_INTERVAL`

Scanner polling frequency in milliseconds. Lower values increase RPC call volume and may exhaust Alchemy free-tier rate limits. 3000ms is a reasonable starting point; 1000ms requires a Growth-tier plan or above.

---

## DEX Address Reference (Arbitrum)

| DEX | Protocol | Router / Entry Address |
|---|---|---|
| Uniswap V3 | V3 | `0xE592427A0AEce92De3Edee1F18E0157C05861564` |
| SushiSwap | V2 | `0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506` |
| Camelot | V2 | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` |
| TraderJoe | V2 | `0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30` |
| KyberSwap | V2 | `0x6131B5fae19EA4f9D964eAc0408E4408b66337b5` |
| Balancer | V2 | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` |
| Curve | Curve | `0x445FE580eF8d70FF569aB36e80c647af338db351` |
| Fraxswap | V2 | `0x6E9e3E906fA956c9F0e20DF49dD63bA8b7FdA41B` |
| WooFi | WooPP | `0x9D1A92e796db2E6bA7D50C61D4e4C0E25Bb1B4b0` |
| DODO | DODO | `0x6B3d98406779DDca311E6C43553773207b506Fa6` |

## Token Address Reference (Arbitrum)

| Token | Decimals | Address |
|---|---|---|
| WETH | 18 | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` |
| USDC | 6 | `0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8` |
| USDT | 6 | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` |
| DAI | 18 | `0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1` |
| ARB | 18 | `0x912CE59144191C1204E64559FE8253a0e49E6548` |

---

## Flash Loan Mechanics

The bot uses Aave V3 flash loans. The borrowed asset is acquired, used for arbitrage, and repaid within the same atomic transaction.

- **Flash loan fee:** 0.09% of the borrowed amount (Aave V3)
- **Wallet requirement:** only ETH for gas; the loan principal is provided by Aave within the transaction
- **Revert behavior:** if the arbitrage is not profitable at execution time, the transaction reverts and only gas is consumed

---

## Wallet Security

- Use a dedicated wallet — never a personal or exchange wallet
- Store the private key in `.env` only; `.gitignore` is pre-configured to exclude it
- Fund the wallet with only what is required for gas; flash loans provide execution capital
- Rotate the wallet key if it is ever exposed

---

## Deployment Procedure

```bash
# 1. Clone and install dependencies
git clone https://github.com/priteeranjan/enhanced-arbitrage-bot
cd enhanced-arbitrage-bot-complete
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env with your RPC URL, private key, and parameters

# 3. Compile contracts
npm run compile

# 4. Deploy (testnet first, then mainnet)
npm run deploy:testnet        # validate on Arbitrum Sepolia
npm run deploy:arbitrum       # production deployment

# 5. Add deployed contract address to .env
# BOT_CONTRACT_ADDRESS=0xYourAddress

# 6. Start the scanner
npm run bot:arbitrum
```

---

See `docs/STRATEGY_GUIDE.md` for advanced optimization and `QUICKSTART.md` for a condensed setup walkthrough.
