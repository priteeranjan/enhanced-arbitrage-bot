# Arbitrage Bot — Rust Edition

A high-performance rewrite of the JS arbitrage bot.

## Why Rust?

| Feature | JS Version | Rust Version |
|---|---|---|
| Price fetching | Simulated (Math.random) | Real on-chain (concurrent RPC) |
| Concurrency | Single-threaded event loop | Tokio async — all DEX calls in parallel |
| Error handling | try/catch crashes on bad data | `Result<T>` — never panics on network errors |
| Speed | ~50ms per scan | ~5ms per scan |
| Memory | Node.js overhead | ~2MB binary |

## Prerequisites — C toolchain required

Rust crates that handle cryptography (TLS) require a C compiler to build.
Pick **one** of the options below, then proceed to Quick Start.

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
No changes to the Rust toolchain needed after installation.

---

## Quick Start

```bash
# 1. Install Rust  (skip if already installed)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# 2. Configure
cp .env.example .env
# Edit .env with your Alchemy RPC key

# 3. Build
cargo build --release

# 4. Run (simulation — no RPC needed)
cargo run -- --simulate

# 5. Run (live, Arbitrum mainnet)
cargo run --release

# 6. Live with triangular arb enabled
cargo run --release -- --triangular

# 7. Custom interval and min profit
cargo run --release -- --interval 2000 --min-profit 0.005
```

## CLI Flags

| Flag | Short | Default | Description |
|---|---|---|---|
| `--simulate` | `-s` | off | Simulate prices, no RPC needed |
| `--triangular` | `-t` | off | Enable 3/4-hop triangular scanning |
| `--interval` | `-i` | 3000 | Scan interval in ms |
| `--min-profit` | `-p` | from .env | Minimum profit threshold (ETH) |

## Architecture

```
src/
├── main.rs         CLI, main loop, live/sim dispatch
├── config.rs       Loads .env configuration
├── types.rs        Shared types: Token, Pair, Dex, Opportunity
├── dex.rs          Contract ABIs + on-chain price fetching
├── scanner.rs      Multi-DEX scanner (live + simulation)
├── triangular.rs   Triangular arbitrage path scanner
└── stats.rs        Runtime statistics
```

## DEXes Monitored

- SushiSwap (V2)
- Camelot (V2)
- TraderJoe (V2)
- Uniswap V3 — 0.3% and 0.05% fee tiers

## Pairs Monitored

WETH/USDC · WETH/USDT · WETH/DAI · USDC/USDT · WETH/ARB · ARB/USDC

## Triangular Paths

- ETH → USDC → DAI → ETH
- ETH → USDT → USDC → ETH
- ETH → ARB → USDC → ETH
- USDC → USDT → DAI → USDC (stablecoin)
- ETH → USDC → USDT → DAI → ETH (4-hop)
