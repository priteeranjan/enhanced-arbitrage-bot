use std::time::Instant;

pub struct Stats {
    pub total_scans: u64,
    pub opportunities_found: u64,
    pub total_profit_eth: f64,
    pub best_profit_eth: f64,
    pub best_spread_pct: f64,
    started_at: Instant,
}

impl Stats {
    pub fn new() -> Self {
        Self {
            total_scans: 0,
            opportunities_found: 0,
            total_profit_eth: 0.0,
            best_profit_eth: 0.0,
            best_spread_pct: 0.0,
            started_at: Instant::now(),
        }
    }

    pub fn record_scan(&mut self) {
        self.total_scans += 1;
    }

    pub fn record_opportunity(&mut self, profit_eth: f64, spread_pct: f64) {
        self.opportunities_found += 1;
        self.total_profit_eth += profit_eth;
        if profit_eth > self.best_profit_eth {
            self.best_profit_eth = profit_eth;
        }
        if spread_pct > self.best_spread_pct {
            self.best_spread_pct = spread_pct;
        }
    }

    pub fn print_summary(&self) {
        let elapsed = self.started_at.elapsed();
        let minutes = elapsed.as_secs() / 60;
        let seconds = elapsed.as_secs() % 60;

        println!(
            "  [Stats] Uptime: {:02}:{:02} | Scans: {} | Opportunities: {} | \
             Potential profit: {:.4} ETH | Best spread: {:.3}%",
            minutes,
            seconds,
            self.total_scans,
            self.opportunities_found,
            self.total_profit_eth,
            self.best_spread_pct,
        );
    }
}

impl Default for Stats {
    fn default() -> Self {
        Self::new()
    }
}
