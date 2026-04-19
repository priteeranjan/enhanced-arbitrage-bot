use anyhow::{Context, Result};
use ethers::types::Address;
use std::str::FromStr;

#[derive(Debug, Clone)]
pub struct Config {
    pub rpc_url: String,
    pub private_key: Option<String>,
    pub bot_contract: Option<Address>,
    pub min_profit_eth: f64,
    pub max_gas_gwei: f64,
    pub loan_amount_eth: f64,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        dotenv::dotenv().ok();
        Ok(Self {
            rpc_url: std::env::var("RPC_URL").context("RPC_URL not set in .env")?,
            private_key: std::env::var("PRIVATE_KEY").ok(),
            bot_contract: std::env::var("BOT_CONTRACT_ADDRESS")
                .ok()
                .filter(|s| !s.is_empty())
                .map(|s| Address::from_str(&s).context("Invalid BOT_CONTRACT_ADDRESS"))
                .transpose()?,
            min_profit_eth: std::env::var("MIN_PROFIT_ETH")
                .unwrap_or_else(|_| "0.01".into())
                .parse()
                .context("Invalid MIN_PROFIT_ETH")?,
            max_gas_gwei: std::env::var("MAX_GAS_GWEI")
                .or_else(|_| std::env::var("MAX_GAS_PRICE_GWEI")) // backwards compat
                .unwrap_or_else(|_| "0.5".into())
                .parse()
                .context("Invalid MAX_GAS_GWEI")?,
            loan_amount_eth: std::env::var("LOAN_AMOUNT_ETH")
                .unwrap_or_else(|_| "1.0".into())
                .parse()
                .context("Invalid LOAN_AMOUNT_ETH")?,
        })
    }
}
