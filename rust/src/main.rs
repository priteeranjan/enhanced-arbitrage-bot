#![allow(dead_code)]

mod config;
mod dex;
mod scanner;
mod stats;
mod triangular;
mod types;

use std::sync::{Arc, Mutex};

use anyhow::Result;
use clap::Parser;
use tokio::time::{sleep, Duration};
use tracing::{info, warn};

use config::Config;
use scanner::{Scanner, SimScanner};
use stats::Stats;
use triangular::{SimTriangularScanner, TriangularScanner};

// ── CLI ───────────────────────────────────────────────────────────────────────

#[derive(Parser)]
#[command(name = "arbitrage-bot")]
#[command(about = "High-performance flash loan arbitrage scanner — Arbitrum")]
struct Cli {
    /// Run in simulation mode (no RPC required)
    #[arg(short, long)]
    simulate: bool,

    /// Also scan triangular arbitrage paths (3-hop and 4-hop)
    #[arg(short, long)]
    triangular: bool,

    /// Scan interval in milliseconds [default: 3000]
    #[arg(short, long, default_value = "3000")]
    interval: u64,

    /// Override minimum profit threshold in ETH
    #[arg(short = 'p', long)]
    min_profit: Option<f64>,
}

// ── Entry point ───────────────────────────────────────────────────────────────

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_target(false)
        .without_time()
        .init();

    let cli = Cli::parse();

    // Load config (tolerates missing .env in simulate mode)
    let config = Config::from_env().unwrap_or_else(|e| {
        if !cli.simulate {
            eprintln!("Config error: {e}");
            eprintln!("Hint: copy .env.example to .env and fill in your keys.");
            std::process::exit(1);
        }
        // Dummy config for simulation
        Config {
            rpc_url: String::new(),
            private_key: None,
            bot_contract: None,
            min_profit_eth: 0.01,
            max_gas_gwei: 0.5,
            loan_amount_eth: 1.0,
        }
    });

    let min_profit = cli.min_profit.unwrap_or(config.min_profit_eth);
    let interval = Duration::from_millis(cli.interval);

    print_banner(min_profit, cli.simulate, cli.triangular, &cli);

    if cli.simulate {
        run_simulation(min_profit, interval, cli.triangular).await
    } else {
        run_live(config, min_profit, interval, cli.triangular).await
    }
}

// ── Live mode ─────────────────────────────────────────────────────────────────

async fn run_live(
    config: Config,
    min_profit: f64,
    interval: Duration,
    with_triangular: bool,
) -> Result<()> {
    use ethers::providers::{Http, Middleware, Provider};

    let provider = Arc::new(Provider::<Http>::try_from(config.rpc_url.as_str())?);

    let chain_id = provider.get_chainid().await?;
    info!("Connected — chain ID: {chain_id}");

    if chain_id.as_u64() != 42161 {
        warn!("Expected Arbitrum (chain 42161), got {chain_id}. Prices may be wrong.");
    }

    let scanner = Scanner::new(Arc::clone(&provider), min_profit);
    let tri_scanner = TriangularScanner::new(min_profit);
    let stats = Arc::new(Mutex::new(Stats::new()));

    loop {
        // Gas gate — skip the scan if network fees exceed the configured cap
        match provider.get_gas_price().await {
            Ok(gas_price) => {
                let gas_gwei = gas_price.as_u64() as f64 / 1_000_000_000.0;
                info!("Gas: {gas_gwei:.3} gwei");
                if gas_gwei > config.max_gas_gwei {
                    warn!(
                        "Gas {gas_gwei:.3} gwei > max {:.3} gwei — skipping scan",
                        config.max_gas_gwei
                    );
                    sleep(interval).await;
                    continue;
                }
            }
            Err(e) => warn!("Could not fetch gas price: {e}"),
        }

        {
            stats.lock().unwrap().record_scan();
        }

        // 2-hop multi-DEX scan
        let opportunities = scanner.scan().await;
        for opp in &opportunities {
            stats.lock().unwrap().record_opportunity(opp.profit_eth, opp.spread_pct);
            info!(
                "OPPORTUNITY | {} | Buy: {} → Sell: {} | Spread: {:.3}% | Profit: {:.6} ETH",
                opp.pair, opp.buy_dex, opp.sell_dex, opp.spread_pct, opp.profit_eth
            );
        }

        // Triangular paths
        if with_triangular {
            let tri_opps = tri_scanner.scan().await;
            for opp in &tri_opps {
                stats.lock().unwrap().record_opportunity(opp.profit_eth, opp.profit_pct);
                info!(
                    "TRIANGULAR  | {} ({} hops) | Profit: {:.6} ETH ({:.3}%)",
                    opp.path, opp.hops, opp.profit_eth, opp.profit_pct
                );
            }
        }

        stats.lock().unwrap().print_summary();
        sleep(interval).await;
    }
}

// ── Simulation mode ───────────────────────────────────────────────────────────

async fn run_simulation(
    min_profit: f64,
    interval: Duration,
    with_triangular: bool,
) -> Result<()> {
    info!("Simulation mode active — no RPC calls made");

    let scanner = SimScanner::new(min_profit);
    let tri_scanner = SimTriangularScanner::new(min_profit);
    let stats = Arc::new(Mutex::new(Stats::new()));

    loop {
        {
            stats.lock().unwrap().record_scan();
        }

        let opportunities = scanner.scan();
        for opp in &opportunities {
            stats.lock().unwrap().record_opportunity(opp.profit_eth, opp.spread_pct);
            info!(
                "[SIM] OPPORTUNITY | {} | Buy: {} → Sell: {} | Spread: {:.3}% | Profit: {:.6} ETH",
                opp.pair, opp.buy_dex, opp.sell_dex, opp.spread_pct, opp.profit_eth
            );
        }

        if with_triangular {
            let tri_opps = tri_scanner.scan();
            for opp in &tri_opps {
                stats.lock().unwrap().record_opportunity(opp.profit_eth, opp.profit_pct);
                info!(
                    "[SIM] TRIANGULAR  | {} ({} hops) | Profit: {:.6} ETH ({:.3}%)",
                    opp.path, opp.hops, opp.profit_eth, opp.profit_pct
                );
            }
        }

        stats.lock().unwrap().print_summary();
        sleep(interval).await;
    }
}

// ── Banner ────────────────────────────────────────────────────────────────────

fn print_banner(min_profit: f64, simulate: bool, triangular: bool, cli: &Cli) {
    println!("\n══════════════════════════════════════════════");
    println!("  Enhanced Flash Loan Arbitrage Bot");
    println!("  Rust Edition  —  High Performance");
    println!("══════════════════════════════════════════════");
    println!("  Mode          : {}", if simulate { "SIMULATION" } else { "LIVE (Arbitrum)" });
    println!("  DEXes         : SushiSwap, Camelot, TraderJoe, UniswapV3");
    println!("  Pairs         : WETH/USDC, WETH/USDT, WETH/DAI, USDC/USDT, WETH/ARB, ARB/USDC");
    println!("  Triangular    : {}", if triangular { "enabled" } else { "disabled (use -t to enable)" });
    println!("  Min profit    : {min_profit:.4} ETH");
    println!("  Interval      : {}ms", cli.interval);
    println!("══════════════════════════════════════════════\n");
}
