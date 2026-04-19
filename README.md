# Enhanced Flash Loan Arbitrage Bot

A production-grade on-chain arbitrage system for Arbitrum. Scans 10+ DEXes concurrently, detects multi-hop price inefficiencies, and executes via Aave V3 flash loans with optional Flashbots MEV protection.

---

## Features

- **Multi-DEX scanning** — concurrent price queries across Uniswap V3, SushiSwap, Camelot, TraderJoe, Curve, Balancer, KyberSwap, WooFi, DODO, Fraxswap
- **Triangular arbitrage** — 3-hop and 4-hop circular path analysis for compound spread capture
- **Flashbots integration** — private mempool bundles eliminate gas cost on failed transactions
- **Rust high-performance engine** — real on-chain RPC calls via `ethers-rs` + `tokio`, ~5ms scan latency vs ~50ms in Node.js
- **Testnet support** — full Arbitrum Sepolia environment for strategy validation before mainnet deployment

---

## Repository Structure

```
enhanced-arbitrage-bot-complete/
├── README.md
├── QUICKSTART.md
├── package.json
├── hardhat.config.js
├── .env.example                         ← Configuration template
│
├── contracts/
│   └── ArbitrumFlashLoanBot.sol         ← Aave V3 flash loan receiver + execution logic
│
├── scripts/
│   └── deploy-arbitrum.js               ← Hardhat deployment script
│
├── bot/                                 ← JavaScript strategy runners
│   ├── enhanced-bot.js                  ← Full-featured: multi-DEX + triangular + Flashbots
│   ├── multi-dex-bot.js                 ← Multi-DEX price scanner
│   ├── triangular-arb.js                ← Triangular path scanner
│   ├── flashbots-bot.js                 ← Flashbots bundle executor
│   ├── speed-optimized-bot.js           ← Low-latency execution variant
│   └── auto-execute-bot.js              ← Automated execution runner
│
├── docs/
│   ├── DEPLOYMENT_GUIDE.md              ← Network configuration and deployment reference
│   └── STRATEGY_GUIDE.md               ← Advanced strategy and optimization reference
│
└── rust/                                ← High-performance scanner (Rust)
    ├── src/
    └── README.md
```

---

## Quick Start

### Testnet — Arbitrum Sepolia

```bash
npm install
cp .env.example .env
# Configure .env with your Alchemy Sepolia RPC and wallet key
npm run deploy:testnet
npm run bot:testnet
```

### Mainnet — Arbitrum

```bash
npm install
cp .env.example .env
# Configure .env with your Alchemy Arbitrum RPC, wallet key, and deployed contract address
npm run deploy:arbitrum
npm run bot:arbitrum
```

### Rust High-Performance Scanner

```bash
cd rust
cargo build --release

cargo run -- --simulate                        # Simulation mode (no RPC required)
cargo run --release                            # Live mode (Arbitrum mainnet)
cargo run --release -- --triangular            # With triangular path scanning
cargo run --release -- --interval 2000 --min-profit 0.005
```

---

## CLI Reference

| Command | Description |
|---|---|
| `npm run deploy:testnet` | Deploy contract to Arbitrum Sepolia |
| `npm run deploy:arbitrum` | Deploy contract to Arbitrum mainnet |
| `npm run bot:testnet` | Run scanner on testnet |
| `npm run bot:arbitrum` | Run scanner on Arbitrum mainnet |
| `npm run bot:multi-dex` | Multi-DEX price scanner |
| `npm run bot:triangular` | Triangular arbitrage scanner |
| `npm run bot:flashbots` | Flashbots-protected executor |
| `npm run bot:speed` | Low-latency execution variant |
| `npm run bot:auto` | Automated execution runner |

---

## DEXes Monitored

Uniswap V3 · SushiSwap · Camelot · TraderJoe · Curve · Balancer · KyberSwap · WooFi · DODO · Fraxswap

## Pairs Monitored

WETH/USDC · WETH/USDT · WETH/DAI · USDC/USDT · WETH/ARB · ARB/USDC

---

## Configuration

Copy `.env.example` to `.env` and set:

```env
NETWORK=arbitrum
RPC_URL=https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY
ALCHEMY_API_KEY=your_key
PRIVATE_KEY=your_dedicated_wallet_private_key
BOT_CONTRACT_ADDRESS=0xYourDeployedContract
MIN_PROFIT_ETH=0.01
MAX_GAS_GWEI=0.5
LOAN_AMOUNT_ETH=10
```

> Use a dedicated wallet address. Never commit `.env` to version control — it is excluded by `.gitignore`.

---

## How It Works

1. **Scan** — every interval, the scanner queries all DEX/pair combinations concurrently
2. **Detect** — spreads exceeding the configured threshold (after flash loan fee + gas) are flagged
3. **Execute** — a flash loan is requested from Aave V3; the borrowed asset is swapped on the buy DEX, then sold on the sell DEX; profit is retained and the loan repaid atomically
4. **Revert** — if the trade is not profitable at execution time, the transaction reverts; only gas is consumed

Flash loan fee: **0.09%** (Aave V3). If the net profit after fee and gas is negative, the transaction does not execute.

---

## Documentation

| File | Contents |
|---|---|
| `QUICKSTART.md` | Step-by-step environment setup and deployment walkthrough |
| `docs/DEPLOYMENT_GUIDE.md` | Network selection, parameter reference, DEX addresses |
| `docs/STRATEGY_GUIDE.md` | Advanced strategy, tuning, MEV protection, risk model |
| `rust/README.md` | Rust scanner architecture and build instructions |

---

## Risk Disclaimer

This software is provided for educational and research purposes. On-chain arbitrage involves significant financial risk including smart contract vulnerabilities, MEV competition, gas cost volatility, liquidity risk, and adverse market conditions. Conduct thorough testing on testnet before any mainnet deployment. Audit the contract code independently before deploying with significant funds. Only deploy capital you are fully prepared to lose.
