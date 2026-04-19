use anyhow::Result;
use ethers::{
    contract::abigen,
    providers::{Http, Provider},
    types::{Address, U256},
};
use std::sync::Arc;

use crate::types::{addr, Dex, Pair, Protocol, Token};

// ── Contract ABIs ────────────────────────────────────────────────────────────

abigen!(
    IUniswapV2Router,
    r#"[
        function getAmountsOut(uint256 amountIn, address[] path) external view returns (uint256[] amounts)
    ]"#
);

abigen!(
    IUniswapV3Factory,
    r#"[
        function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address pool)
    ]"#
);

abigen!(
    IUniswapV3Pool,
    r#"[
        function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked),
        function token0() external view returns (address)
    ]"#
);

// ── DEX registry ─────────────────────────────────────────────────────────────

pub fn all_dexes() -> Vec<Dex> {
    vec![
        Dex {
            name: "SushiSwap",
            protocol: Protocol::UniswapV2,
            address: addr::SUSHISWAP_ROUTER.parse().unwrap(),
            factory: addr::SUSHISWAP_FACTORY.parse().unwrap(),
        },
        Dex {
            name: "Camelot",
            protocol: Protocol::UniswapV2,
            address: addr::CAMELOT_ROUTER.parse().unwrap(),
            factory: addr::CAMELOT_FACTORY.parse().unwrap(),
        },
        Dex {
            name: "TraderJoe",
            protocol: Protocol::UniswapV2,
            address: addr::TRADERJOE_ROUTER.parse().unwrap(),
            factory: addr::TRADERJOE_FACTORY.parse().unwrap(),
        },
        Dex {
            name: "UniswapV3(0.3%)",
            protocol: Protocol::UniswapV3 { fee: 3000 },
            address: addr::UNISWAP_V3_ROUTER.parse().unwrap(),
            factory: addr::UNISWAP_V3_FACTORY.parse().unwrap(),
        },
        Dex {
            name: "UniswapV3(0.05%)",
            protocol: Protocol::UniswapV3 { fee: 500 },
            address: addr::UNISWAP_V3_ROUTER.parse().unwrap(),
            factory: addr::UNISWAP_V3_FACTORY.parse().unwrap(),
        },
    ]
}

// ── Token registry ────────────────────────────────────────────────────────────

pub fn weth()  -> Token { Token::new("WETH", addr::WETH,  18) }
pub fn usdc()  -> Token { Token::new("USDC", addr::USDC,   6) }
pub fn usdt()  -> Token { Token::new("USDT", addr::USDT,   6) }
pub fn dai()   -> Token { Token::new("DAI",  addr::DAI,   18) }
pub fn arb()   -> Token { Token::new("ARB",  addr::ARB,   18) }

pub fn all_pairs() -> Vec<Pair> {
    // 1 ETH worth of each token_in
    let one_eth: u128 = 1_000_000_000_000_000_000; // 1e18
    let one_usdc: u128 = 1_000_000;                 // 1 USDC (6 decimals)

    vec![
        Pair::new("WETH/USDC", weth(), usdc(), one_eth),
        Pair::new("WETH/USDT", weth(), usdt(), one_eth),
        Pair::new("WETH/DAI",  weth(), dai(),  one_eth),
        Pair::new("USDC/USDT", usdc(), usdt(), one_usdc * 1000),
        Pair::new("WETH/ARB",  weth(), arb(),  one_eth),
        Pair::new("ARB/USDC",  arb(),  usdc(), one_eth),
    ]
}

// ── Price fetching ────────────────────────────────────────────────────────────

/// Returns the raw amount_out for the given DEX and pair, or None if unavailable.
pub async fn fetch_price(
    provider: Arc<Provider<Http>>,
    dex: &Dex,
    pair: &Pair,
) -> Option<u128> {
    match dex.protocol {
        Protocol::UniswapV2 => {
            fetch_v2_price(provider, dex.address, &pair.token_in, &pair.token_out, pair.amount_in)
                .await
                .ok()
        }
        Protocol::UniswapV3 { fee } => {
            fetch_v3_price(
                provider,
                dex.factory,
                &pair.token_in,
                &pair.token_out,
                pair.amount_in,
                fee,
            )
            .await
            .ok()
        }
    }
}

async fn fetch_v2_price(
    provider: Arc<Provider<Http>>,
    router: Address,
    token_in: &Token,
    token_out: &Token,
    amount_in: u128,
) -> Result<u128> {
    let contract = IUniswapV2Router::new(router, Arc::clone(&provider));
    let amounts = contract
        .get_amounts_out(
            U256::from(amount_in),
            vec![token_in.address, token_out.address],
        )
        .call()
        .await?;
    Ok(amounts[1].as_u128())
}

/// Reads UniswapV3 pool slot0 to get a spot price and converts it to an
/// equivalent amount_out (no fee or impact correction — good for spread detection).
async fn fetch_v3_price(
    provider: Arc<Provider<Http>>,
    factory: Address,
    token_in: &Token,
    token_out: &Token,
    amount_in: u128,
    fee: u32,
) -> Result<u128> {
    // 1. Look up the pool address
    let factory_contract = IUniswapV3Factory::new(factory, Arc::clone(&provider));
    let pool_addr: Address = factory_contract
        .get_pool(token_in.address, token_out.address, fee)
        .call()
        .await?;

    if pool_addr == Address::zero() {
        anyhow::bail!("No V3 pool for this pair at fee={}", fee);
    }

    // 2. Read slot0 for the current sqrt price
    let pool = IUniswapV3Pool::new(pool_addr, Arc::clone(&provider));
    let slot0 = pool.slot_0().call().await?;
    let sqrt_price_x96: U256 = slot0.0;

    // 3. Determine token ordering (V3 always has token0 < token1 by address)
    let token0_addr: Address = pool.token_0().call().await?;
    let token_in_is_token0 = token_in.address == token0_addr;

    // 4. Convert sqrtPriceX96 → effective amount_out
    //    price = (sqrtPriceX96 / 2^96)^2  (in raw token1/token0 terms)
    let sqrt_f64 = u256_to_f64(sqrt_price_x96);
    let q96 = 2f64.powi(96);
    let price_raw = (sqrt_f64 / q96).powi(2); // token1_raw per token0_raw

    let amount_out = if token_in_is_token0 {
        // buying token_out (= token1) with token_in (= token0)
        let decimal_adj = 10f64.powi(
            token_in.decimals as i32 - token_out.decimals as i32,
        );
        // amount_out_raw = amount_in_raw * price_raw / decimal_adj
        (amount_in as f64 * price_raw * decimal_adj) as u128
    } else {
        // token_in is token1 → invert price
        let decimal_adj = 10f64.powi(
            token_out.decimals as i32 - token_in.decimals as i32,
        );
        (amount_in as f64 / price_raw * decimal_adj) as u128
    };

    Ok(amount_out)
}

fn u256_to_f64(v: U256) -> f64 {
    // Safe lossy conversion: U256 → f64 via the low 128 bits if the value
    // fits, otherwise scale down to avoid overflow.
    if v <= U256::from(u128::MAX) {
        v.as_u128() as f64
    } else {
        // Shift right by 64 bits then multiply back — loses some precision but
        // avoids overflow and is fine for price comparison purposes.
        let shifted = v >> 64;
        shifted.as_u128() as f64 * 2f64.powi(64)
    }
}
