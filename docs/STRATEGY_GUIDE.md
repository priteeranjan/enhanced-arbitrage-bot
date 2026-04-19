# Advanced Strategy Guide

Technical reference for multi-DEX scanning, triangular arbitrage, Flashbots integration, and execution optimization.

---

## Multi-DEX Scanning

### Why coverage width matters

Price discovery across DEXes is fragmented. With _n_ DEXes monitored, you have _n(n−1)/2_ pairwise comparisons per trading pair:

```
 2 DEXes →  1 comparison per pair
 5 DEXes → 10 comparisons per pair
10 DEXes → 45 comparisons per pair
```

Wider coverage does not simply surface more signals — it builds a more accurate picture of true market price, reducing false positives and improving execution quality.

### DEX selection rationale

| DEX | Why it diverges |
|---|---|
| Uniswap V3 | Dominant liquidity; benchmark price |
| SushiSwap | V2 AMM; diverges from V3 during volatility |
| Camelot | Native Arbitrum AMM; exclusive liquidity for ARB pairs |
| TraderJoe | Active on Arbitrum; low correlation with SushiSwap |
| Curve | Stablecoin specialist; mismatches on USDC/USDT/DAI |
| Balancer | Weighted pool model; diverges asymmetrically |
| KyberSwap | Concentrated liquidity; frequent short-lived spreads |
| WooFi | Market-maker model; price methodology differs from AMMs |
| DODO | PMM algorithm; distinct price trajectory from x*y=k pools |
| Fraxswap | TWAMM design; lagging price during large directional flows |

---

## Triangular Arbitrage

### Mechanics

Standard 2-hop arbitrage requires a single pair's spread to exceed total execution cost. Triangular arbitrage distributes the profit target across multiple hops:

```
2-hop:  A → B → A            (requires one spread > cost)
3-hop:  A → B → C → A        (three partial spreads can sum to > cost)
4-hop:  A → B → C → D → A    (four partial spreads)
```

A pair whose spread is below the 2-hop profitability threshold may still contribute to a profitable circular path when combined with other legs.

### Paths monitored

| Path | Hops | Type |
|---|---|---|
| ETH → USDC → DAI → ETH | 3 | Stablecoin peg deviation |
| ETH → USDT → USDC → ETH | 3 | Stablecoin peg deviation |
| ETH → ARB → USDC → ETH | 3 | Native token spread |
| USDC → USDT → DAI → USDC | 3 | Pure stablecoin circuit |
| ETH → USDC → USDT → DAI → ETH | 4 | Compounded stablecoin path |

### Constraints

- Each additional hop adds gas cost (~20,000–50,000 gas per swap)
- Every leg must have sufficient liquidity to absorb the loan size without excessive slippage
- Longer paths have more surface area for execution failure (each leg is a potential revert point)

---

## Flashbots MEV Protection

### Problem

Public mempool transactions are visible to MEV searchers. An arbitrage transaction pending in the mempool can be frontrun or sandwiched, causing it to revert after gas is consumed.

### Solution

Flashbots bundles submit transactions directly to block builders via a private relay. Transactions in a bundle either execute atomically or are not included at all — no gas is consumed on failure.

```bash
npm install @flashbots/ethers-provider-bundle
npm run bot:flashbots
```

### When Flashbots is most effective

| Network | MEV environment | Flashbots impact |
|---|---|---|
| Ethereum mainnet | Highly competitive mempool | High — eliminates frontrun and failed-tx gas costs |
| Arbitrum | Centralized sequencer; limited frontrunning | Moderate — eliminates failed-tx gas on reverts |

---

## Profit Threshold Calibration

### Cost model

```
net_profit = (spread_pct − flash_fee_pct) × loan_amount − gas_cost_eth

flash_fee_pct  = 0.09%  (Aave V3)
gas_cost_eth   ≈ 0.0001–0.0005 ETH on Arbitrum
               ≈ 0.005–0.02 ETH on Ethereum mainnet
```

Setting `MIN_PROFIT_ETH` below gas cost creates guaranteed losses. Setting it too high causes the bot to skip valid trades.

### Calibration process

1. Run in monitoring-only mode for 24–48 hours (observe spreads without executing)
2. Collect the distribution of detected spread sizes
3. Identify the noise floor (spreads from illiquid pools, price calculation artifacts)
4. Set `MIN_PROFIT_ETH` above the noise floor with a margin that accounts for gas volatility
5. Re-calibrate after significant market structure changes

---

## Execution Latency

On liquid pairs, arbitrage windows are often measured in milliseconds before competing bots fill them.

| Layer | Scan latency | Data source |
|---|---|---|
| Node.js (JS bots) | ~50ms | Simulated + on-chain |
| Rust scanner | ~5ms | Real on-chain (concurrent RPC) |

The Rust scanner achieves lower latency through:

- `tokio::spawn` — all DEX/pair RPC calls execute concurrently within a single scan interval
- Zero V8 runtime overhead
- Real `getAmountsOut` / `slot0` on-chain data vs JavaScript simulation

For time-sensitive environments, use the Rust scanner for signal detection and route execution through the JS layer for transaction construction, or extend the Rust binary to include execution.

---

## Spread Sanity Cap

The scanner applies a **5% maximum spread cap** to filter out stale prices and low-liquidity pool artifacts. Any detected spread above 5% is discarded as data noise rather than a real opportunity.

To adjust this threshold in the Rust scanner, see `rust/src/scanner.rs`, `find_opportunities`.

---

## Risk Model

| Risk | Description | Mitigation |
|---|---|---|
| Smart contract vulnerability | Bug in flash loan receiver or execution logic | Testnet validation; independent audit before significant deployment |
| MEV competition | Faster or better-connected bots capture the same opportunity | Flashbots protection; Rust scanner for lower latency |
| Price impact / slippage | Large loan principal moves the market mid-execution | Cap `LOAN_AMOUNT_ETH` to pool liquidity depth |
| Gas spike | Network congestion makes trades unprofitable at execution time | `MAX_GAS_GWEI` hard cap |
| Stale / incorrect prices | RPC data lag or calculation errors create phantom opportunities | 5% spread sanity cap; V3 slot0 price validation |
| Liquidity withdrawal | Pool drained between scan and execution | Transaction-level profitability check; revert on negative outcome |

---

## Monitoring and Operations

```bash
# View live opportunity log
tail -f logs/opportunities.log

# Rust scanner — custom parameters
cargo run --release -- --interval 1000 --min-profit 0.005 --triangular

# Check on-chain state
cast balance <wallet_address> --rpc-url $RPC_URL
cast call $BOT_CONTRACT_ADDRESS "owner()" --rpc-url $RPC_URL

# Withdraw accumulated profits from contract
npm run withdraw
```

---

## Optimization Checklist

- [ ] Validate on Arbitrum Sepolia before mainnet deployment
- [ ] Run 24h monitoring-only pass before enabling execution
- [ ] Set `MIN_PROFIT_ETH` above measured noise floor with gas headroom
- [ ] Size `LOAN_AMOUNT_ETH` to pool liquidity depth, not arbitrarily large
- [ ] Enable Flashbots for mainnet execution to eliminate failed-tx gas waste
- [ ] Use Rust scanner for lowest signal latency
- [ ] Monitor logs for abnormal spread frequencies that may indicate RPC or config issues

---

See `docs/DEPLOYMENT_GUIDE.md` for network configuration and address reference.
