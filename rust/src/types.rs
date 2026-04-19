use ethers::types::Address;
use std::str::FromStr;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Protocol {
    UniswapV2,
    UniswapV3 { fee: u32 },
}

#[derive(Debug, Clone)]
pub struct Dex {
    pub name: &'static str,
    pub protocol: Protocol,
    /// Router address (V2) or SwapRouter address (V3)
    pub address: Address,
    /// Factory address used to look up pair/pool
    pub factory: Address,
}

#[derive(Debug, Clone)]
pub struct Token {
    pub symbol: &'static str,
    pub address: Address,
    pub decimals: u8,
}

impl Token {
    pub fn new(symbol: &'static str, addr: &str, decimals: u8) -> Self {
        Self {
            symbol,
            address: Address::from_str(addr).expect("valid token address"),
            decimals,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Pair {
    pub name: &'static str,
    pub token_in: Token,
    pub token_out: Token,
    /// Amount to simulate in (in token_in raw units, e.g. 1e18 for 1 WETH)
    pub amount_in: u128,
}

impl Pair {
    pub fn new(
        name: &'static str,
        token_in: Token,
        token_out: Token,
        amount_in: u128,
    ) -> Self {
        Self { name, token_in, token_out, amount_in }
    }
}

#[derive(Debug, Clone)]
pub struct ArbitrageOpportunity {
    pub pair: String,
    pub buy_dex: String,
    pub sell_dex: String,
    pub profit_eth: f64,
    pub spread_pct: f64,
}

#[derive(Debug, Clone)]
pub struct TriangularOpportunity {
    pub path: String,
    pub profit_eth: f64,
    pub profit_pct: f64,
    pub hops: usize,
}

// ── Arbitrum token addresses ────────────────────────────────────────────────

pub mod addr {
    pub const WETH:  &str = "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1";
    pub const USDC:  &str = "0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8";
    pub const USDT:  &str = "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
    pub const DAI:   &str = "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1";
    pub const ARB:   &str = "0x912CE59144191C1204E64559FE8253a0e49E6548";

    // Factories
    pub const UNISWAP_V3_FACTORY:  &str = "0x1F98431c8aD98523631AE4a59f267346ea31F984";
    pub const SUSHISWAP_FACTORY:   &str = "0xc35DADB65012eC5796536bD9864eD8773aBc74C4";
    pub const CAMELOT_FACTORY:     &str = "0x6EcCab422D763aC031210895C81787E87B43A652";
    pub const TRADERJOE_FACTORY:   &str = "0xaE4EC9901c3076D0DdBe76A520F9E90a6227aCB7";

    // Routers
    pub const SUSHISWAP_ROUTER:    &str = "0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506";
    pub const CAMELOT_ROUTER:      &str = "0xc873fEcbd354f5A56E00E710B90EF4201db2448d";
    pub const TRADERJOE_ROUTER:    &str = "0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30";
    pub const UNISWAP_V3_ROUTER:   &str = "0xE592427A0AEce92De3Edee1F18E0157C05861564";
    pub const UNISWAP_V3_QUOTER:   &str = "0x61fFE014bA17989E743c5F6cB21bF9697530B21e";
}
