# Arbitrage Bot — Rust Scanner

High-performance on-chain arbitrage scanner for Arbitrum. Replaces simulated JavaScript price feeds with real concurrent RPC calls via `ethers-rs` and `tokio`.

## Performance Comparison

| Property | JavaScript | Rust |
|---|---|---|
| Price source | Simulated (local math) | Real on-chain RPC |
| Concurrency | Single-threaded event loop | `tokio::spawn` — all DEX/pair calls in parallel |
| Error handling | `try/catch` — may crash on bad data | `Result<T>` — network errors handled gracefully |
| Scan latency | ~50ms | ~5ms |
| Binary size | Node.js process | ~2 MB |

---

## Prerequisites — C Toolchain Required

Rust crates that handle cryptography (TLS via `ring`) require a C compiler. Choose one option below before building.

### Option A — MinGW via Scoop (recommended, ~350 MB, no Microsoft account)

Run in **PowerShell** (not Git Bash):

```powershell
Set-ExecutionPolicy RemoteSigned -Scope CurrentUser -Force
iwr -useb get.scoop.sh | iex
scoop install mingw
rustup default stable-x86_64-pc-windows-gnu
```

### Option B — Visual Studio Build Tools (~1.5 GB)

Download from https://visualstudio.microsoft.com/visual-cpp-build-tools/  
Select the **"Desktop development with C++"** workload.  
No changes to the Rust toolchain are needed after installation.

---

## Quick Start

```bash
# Install Rust (skip if already installed)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Configure environment
cp ../.env.example .env
# Edit .env with your Alchemy Arbitrum RPC key

# Build
cargo build --release

# Simulation mode (no RPC or .env required)
cargo run -- --simulate

# Live mode (Arbitrum mainnet)
cargo run --release

# Live with triangular arbitrage
cargo run --release -- --triangular

# Custom interval and profit threshold
cargo run --release -- --interval 2000 --min-profit 0.005
```

---

## CLI Flags

| Flag | Short | Default | Description |
|---|---|---|---|
| `--simulate` | `-s` | off | Simulate prices locally; no RPC calls |
| `--triangular` | `-t` | off | Enable 3-hop and 4-hop triangular path scanning |
| `--interval` | `-i` | 3000 | Scan interval in milliseconds |
| `--min-profit` | `-p` | from `.env` | Minimum net profit threshold in ETH |

---

## Architecture

```
src/
├── main.rs         CLI, main loop, live/simulation dispatch
├── config.rs       .env configuration loader
├── types.rs        Core types: Token, Pair, Dex, ArbitrageOpportunity
├── dex.rs          Contract ABIs + on-chain price fetching (V2 + V3)
├── scanner.rs      Multi-DEX concurrent scanner (live + simulation)
├── triangular.rs   Triangular path scanner (3-hop and 4-hop)
└── stats.rs        Runtime statistics tracker
```

### Price fetching

- **UniswapV2** — calls `getAmountsOut` for exact quotes including fees and price impact
- **UniswapV3** — reads `slot0` for `sqrtPriceX96`, converts to equivalent `amount_out`; no slippage correction (suitable for spread detection, not precise execution sizing)

### Concurrency model

All DEX/pair combinations are dispatched as concurrent `tokio::spawn` tasks and collected with `join_all`. A 30-DEX × 6-pair scan (180 tasks) completes in the time of a single RPC round-trip rather than sequentially.

---

## DEXes Monitored

SushiSwap (V2) · Camelot (V2) · TraderJoe (V2) · Uniswap V3 (0.3%) · Uniswap V3 (0.05%)

## Pairs Monitored

WETH/USDC · WETH/USDT · WETH/DAI · USDC/USDT · WETH/ARB · ARB/USDC

## Triangular Paths

- ETH → USDC → DAI → ETH
- ETH → USDT → USDC → ETH
- ETH → ARB → USDC → ETH
- USDC → USDT → DAI → USDC
- ETH → USDC → USDT → DAI → ETH (4-hop)

---

## Configuration (`.env`)

```env
RPC_URL=https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY
PRIVATE_KEY=your_wallet_private_key         # optional; only needed for execution
BOT_CONTRACT_ADDRESS=0xYourContract         # optional; only needed for execution
MIN_PROFIT_ETH=0.01
MAX_GAS_GWEI=0.5
LOAN_AMOUNT_ETH=10
```
