use std::{collections::HashMap, sync::Arc};

use ethers::providers::{Http, Provider};
use futures::future::join_all;
use rand::Rng;

use crate::{
    dex::{all_dexes, all_pairs, fetch_price},
    types::{ArbitrageOpportunity, Dex, Pair},
};

// ── Live scanner ─────────────────────────────────────────────────────────────

pub struct Scanner {
    provider: Arc<Provider<Http>>,
    dexes: Vec<Dex>,
    pairs: Vec<Pair>,
    min_profit_eth: f64,
}

impl Scanner {
    pub fn new(provider: Arc<Provider<Http>>, min_profit_eth: f64) -> Self {
        Self {
            provider,
            dexes: all_dexes(),
            pairs: all_pairs(),
            min_profit_eth,
        }
    }

    /// Fetches prices from every (DEX, pair) combination concurrently, then
    /// compares prices across DEXes to find profitable spreads.
    pub async fn scan(&self) -> Vec<ArbitrageOpportunity> {
        // Collect owned combinations first so tokio::spawn closures are 'static
        let combos: Vec<(Dex, Pair)> = self
            .pairs
            .iter()
            .flat_map(|pair| {
                self.dexes
                    .iter()
                    .map(move |dex| (dex.clone(), pair.clone()))
            })
            .collect();

        let tasks: Vec<_> = combos
            .into_iter()
            .map(|(dex, pair)| {
                let provider = Arc::clone(&self.provider);
                tokio::spawn(async move {
                    let price = fetch_price(provider, &dex, &pair).await;
                    (dex.name, pair.name, price)
                })
            })
            .collect();

        let results = join_all(tasks).await;

        // Collect prices keyed by (dex_name, pair_name)
        let mut price_map: HashMap<(&'static str, &'static str), u128> = HashMap::new();
        for res in results.into_iter().flatten() {
            let (dex_name, pair_name, maybe_price) = res;
            if let Some(price) = maybe_price {
                tracing::debug!("PRICE | {dex_name} | {pair_name} | {price}");
                price_map.insert((dex_name, pair_name), price);
            }
        }

        self.find_opportunities(&price_map)
    }

    fn find_opportunities(
        &self,
        price_map: &HashMap<(&'static str, &'static str), u128>,
    ) -> Vec<ArbitrageOpportunity> {
        let mut opportunities = Vec::new();

        for pair in &self.pairs {
            // Collect prices for this pair across all DEXes
            let dex_prices: Vec<(&str, u128)> = self
                .dexes
                .iter()
                .filter_map(|d| {
                    price_map
                        .get(&(d.name, pair.name))
                        .map(|&p| (d.name, p))
                })
                .collect();

            if dex_prices.len() < 2 {
                continue;
            }

            let min = dex_prices
                .iter()
                .min_by_key(|x| x.1)
                .unwrap();
            let max = dex_prices
                .iter()
                .max_by_key(|x| x.1)
                .unwrap();

            if min.1 == 0 {
                continue;
            }

            let spread_pct = (max.1 as f64 - min.1 as f64) / min.1 as f64 * 100.0;

            // Spreads above 5% indicate stale/bad data (low-liquidity pools, price calc errors)
            if spread_pct > 5.0 {
                continue;
            }

            // Gas on Arbitrum is ~$0.20-0.50 ≈ 0.0001-0.00025 ETH
            // Only report if spread justifies the flash loan + gas overhead
            let profit_eth = calculate_profit_eth(spread_pct, pair.amount_in, &pair.token_in);

            if profit_eth >= self.min_profit_eth {
                opportunities.push(ArbitrageOpportunity {
                    pair: pair.name.to_string(),
                    buy_dex: min.0.to_string(),
                    sell_dex: max.0.to_string(),
                    profit_eth,
                    spread_pct,
                });
            }
        }

        opportunities.sort_by(|a, b| {
            b.profit_eth
                .partial_cmp(&a.profit_eth)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        opportunities
    }
}

/// Rough profit estimate in ETH: spread minus Aave 0.09% flash fee and gas.
fn calculate_profit_eth(spread_pct: f64, amount_in: u128, token_in: &crate::types::Token) -> f64 {
    const FLASH_FEE_PCT: f64 = 0.09;
    const GAS_COST_ETH: f64 = 0.0002; // ~$0.40 at $2000/ETH

    let gross_profit_pct = spread_pct - FLASH_FEE_PCT;
    if gross_profit_pct <= 0.0 {
        return 0.0;
    }

    // Convert amount_in to ETH-equivalent for profit calculation
    let amount_in_eth = amount_in as f64 / 10f64.powi(token_in.decimals as i32);
    let gross = amount_in_eth * gross_profit_pct / 100.0;

    (gross - GAS_COST_ETH).max(0.0)
}

// ── Simulation scanner (no RPC needed) ───────────────────────────────────────

pub struct SimScanner {
    dexes: Vec<Dex>,
    pairs: Vec<Pair>,
    min_profit_eth: f64,
}

impl SimScanner {
    pub fn new(min_profit_eth: f64) -> Self {
        Self {
            dexes: all_dexes(),
            pairs: all_pairs(),
            min_profit_eth,
        }
    }

    /// Simulates price divergence across DEXes using a Gaussian random walk.
    pub fn scan(&self) -> Vec<ArbitrageOpportunity> {
        let mut rng = rand::thread_rng();
        let mut opportunities = Vec::new();

        for pair in &self.pairs {
            // Base price with small random divergence per DEX
            let base: f64 = 1.0;
            let dex_prices: Vec<(&str, f64)> = self
                .dexes
                .iter()
                .map(|d| {
                    // ~0-1.5% random deviation from base price
                    let deviation: f64 = rng.gen_range(-0.015..0.015);
                    (d.name, base * (1.0 + deviation))
                })
                .collect();

            let min = dex_prices
                .iter()
                .copied()
                .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap())
                .unwrap();
            let max = dex_prices
                .iter()
                .copied()
                .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap())
                .unwrap();

            let spread_pct = (max.1 - min.1) / min.1 * 100.0;
            let profit_eth = calculate_profit_eth(spread_pct, pair.amount_in, &pair.token_in);

            if profit_eth >= self.min_profit_eth {
                opportunities.push(ArbitrageOpportunity {
                    pair: pair.name.to_string(),
                    buy_dex: min.0.to_string(),
                    sell_dex: max.0.to_string(),
                    profit_eth,
                    spread_pct,
                });
            }
        }

        opportunities.sort_by(|a, b| {
            b.profit_eth
                .partial_cmp(&a.profit_eth)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        opportunities
    }
}
