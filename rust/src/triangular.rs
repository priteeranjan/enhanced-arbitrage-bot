use rand::Rng;

use crate::types::TriangularOpportunity;

// Each path is a sequence of token symbols tracing a full cycle.
static PATHS: &[(&str, &[&str])] = &[
    ("ETH-USDC-DAI-ETH",        &["WETH", "USDC", "DAI",  "WETH"]),
    ("ETH-USDT-USDC-ETH",       &["WETH", "USDT", "USDC", "WETH"]),
    ("ETH-ARB-USDC-ETH",        &["WETH", "ARB",  "USDC", "WETH"]),
    ("USDC-USDT-DAI-USDC",      &["USDC", "USDT", "DAI",  "USDC"]),
    ("ETH-USDC-USDT-DAI-ETH",   &["WETH", "USDC", "USDT", "DAI", "WETH"]),
];

// ── Live triangular scanner ───────────────────────────────────────────────────

/// Full on-chain triangular scanning would require N sequential quote calls per
/// path (one per hop). That is supported but expensive; for now we expose the
/// simulation version and mark the live version as a planned enhancement.
pub struct TriangularScanner {
    min_profit_eth: f64,
}

impl TriangularScanner {
    pub fn new(min_profit_eth: f64) -> Self {
        Self { min_profit_eth }
    }

    /// Placeholder for live triangular scanning.
    /// Real implementation: for each hop, call getAmountsOut on the best-price
    /// DEX and chain the outputs. Requires the same provider as Scanner.
    pub async fn scan(&self) -> Vec<TriangularOpportunity> {
        // Chain sequential quotes per hop — delegate to simulation until
        // the multi-hop quoter is wired in.
        SimTriangularScanner::new(self.min_profit_eth).scan()
    }
}

// ── Simulation triangular scanner ─────────────────────────────────────────────

pub struct SimTriangularScanner {
    min_profit_eth: f64,
}

impl SimTriangularScanner {
    pub fn new(min_profit_eth: f64) -> Self {
        Self { min_profit_eth }
    }

    /// Simulates each hop with a ±0.3 % price impact, matching the JS version's
    /// 0.997-1.003 multiplier, but using a proper PRNG instead of Math.random().
    pub fn scan(&self) -> Vec<TriangularOpportunity> {
        let mut rng = rand::thread_rng();
        let start_amount: f64 = 1.0; // 1 ETH (or 1 USDC for stable paths)

        let mut results: Vec<TriangularOpportunity> = PATHS
            .iter()
            .filter_map(|(name, tokens)| {
                let mut amount = start_amount;
                let hops = tokens.len() - 1;

                for _ in 0..hops {
                    // Simulate ±0.3% price impact per hop
                    let impact: f64 = rng.gen_range(0.997..1.003);
                    amount *= impact;
                }

                let profit_eth = amount - start_amount;
                let profit_pct = profit_eth / start_amount * 100.0;

                // Subtract gas cost (~$0.40 at $2000/ETH per hop)
                let gas_eth = 0.0002 * hops as f64;
                let net_profit = profit_eth - gas_eth;

                if net_profit >= self.min_profit_eth {
                    Some(TriangularOpportunity {
                        path: name.to_string(),
                        profit_eth: net_profit,
                        profit_pct,
                        hops,
                    })
                } else {
                    None
                }
            })
            .collect();

        results.sort_by(|a, b| {
            b.profit_eth
                .partial_cmp(&a.profit_eth)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        results
    }
}
