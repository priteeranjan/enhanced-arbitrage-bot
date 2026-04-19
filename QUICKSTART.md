# Quick Start

## Prerequisites

- **Node.js 18+** — https://nodejs.org
- **Alchemy account** — free tier sufficient; create an Arbitrum (or Sepolia) app at https://alchemy.com
- **Dedicated wallet** — use a fresh address, never a primary or exchange wallet
- **Rust toolchain** (Rust scanner only) — https://rustup.rs

---

## Option 1: Testnet — Arbitrum Sepolia

Validate your deployment pipeline and strategy with no real funds at risk.

### Step 1 — Get testnet ETH

Visit a Sepolia faucet and fund your wallet:
- https://sepoliafaucet.com
- https://sepolia-faucet.pk910.de

### Step 2 — Configure environment

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```env
NETWORK=sepolia
RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
PRIVATE_KEY=your_wallet_private_key
```

### Step 3 — Deploy contract

```bash
npm run deploy:testnet
```

Copy the deployed contract address from the output and add it to `.env`:

```env
BOT_CONTRACT_ADDRESS=0xYourDeployedAddress
```

### Step 4 — Run the scanner

```bash
npm run bot:testnet
```

---

## Option 2: Mainnet — Arbitrum

### Step 1 — Configure environment

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```env
NETWORK=arbitrum
RPC_URL=https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY
PRIVATE_KEY=your_wallet_private_key
MIN_PROFIT_ETH=0.01
MAX_GAS_GWEI=0.5
LOAN_AMOUNT_ETH=10
```

### Step 2 — Deploy contract

```bash
npm run deploy:arbitrum
```

Add the deployed address to `.env`:

```env
BOT_CONTRACT_ADDRESS=0xYourDeployedAddress
```

### Step 3 — Run the scanner

```bash
# Full-featured bot (multi-DEX + triangular + Flashbots)
npm run bot:arbitrum

# Individual strategy modules
npm run bot:multi-dex       # Multi-DEX scanner
npm run bot:triangular      # Triangular arbitrage scanner
npm run bot:flashbots       # Flashbots-protected executor
npm run bot:speed           # Low-latency execution
npm run bot:auto            # Automated execution
```

---

## Option 3: Rust High-Performance Scanner

The Rust scanner runs real on-chain RPC calls with ~5ms scan latency. Requires a C toolchain — see `rust/README.md` for prerequisites.

```bash
cd rust
cargo build --release

# Simulation mode (no RPC or .env required)
cargo run -- --simulate

# Live mode
cargo run --release

# Live with triangular arbitrage
cargo run --release -- --triangular

# Custom interval and profit threshold
cargo run --release -- --interval 2000 --min-profit 0.005

# All flags
cargo run --release -- --triangular --interval 1500 --min-profit 0.008
```

---

## What to Expect

**First scan:** the bot connects, confirms chain ID, then begins polling all DEX/pair combinations concurrently.

**Console output (live mode):**
```
Connected — chain ID: 42161
OPPORTUNITY | WETH/USDC | Buy: SushiSwap → Sell: Camelot | Spread: 0.312% | Profit: 0.023 ETH
```

Opportunities are intermittent and competitive. Absence of signals is normal during low-volatility periods — monitor for at least 30–60 minutes before adjusting thresholds.

---

## Operational Commands

```bash
# View live log
tail -f logs/opportunities.log

# Check wallet balance
cast balance <wallet_address> --rpc-url $RPC_URL

# Stop the bot
Ctrl+C
```

---

## Troubleshooting

| Error | Solution |
|---|---|
| `npm: command not found` | Install Node.js: https://nodejs.org |
| `Deployment failed` | Ensure wallet has ETH for gas |
| `No opportunities found` | Normal — spreads are intermittent; lower `MIN_PROFIT_ETH` to observe near-threshold signals |
| `Transaction reverted` | A competing bot captured the opportunity; this is expected behavior |
| `cargo: command not found` | Install Rust: https://rustup.rs |
| `ring` build error on Windows | Install MinGW via Scoop — see `rust/README.md` |

---

## Next Steps

- `docs/DEPLOYMENT_GUIDE.md` — network selection, configuration parameters, DEX address reference
- `docs/STRATEGY_GUIDE.md` — triangular arbitrage mechanics, Flashbots integration, threshold tuning, risk model
- `rust/README.md` — Rust scanner architecture and Windows build instructions
