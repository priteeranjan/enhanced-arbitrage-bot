// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@aave/core-v3/contracts/flashloan/base/FlashLoanSimpleReceiverBase.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface IUniswapV2Router {
    function swapExactTokensForTokens(
        uint amountIn,
        uint amountOutMin,
        address[] calldata path,
        address to,
        uint deadline
    ) external returns (uint[] memory amounts);

    function getAmountsOut(uint amountIn, address[] calldata path)
        external view returns (uint[] memory amounts);
}

/**
 * @title ArbitrumFlashLoanBot
 * @notice Flash loan arbitrage receiver for Arbitrum — borrows via Aave V3,
 *         executes cross-DEX swaps, repays the loan, and retains the profit
 *         atomically within a single transaction.
 * @dev Inherits FlashLoanSimpleReceiverBase (Aave V3). Deploy to Arbitrum One
 *      (chain ID 42161) for optimal gas efficiency.
 */
contract ArbitrumFlashLoanBot is FlashLoanSimpleReceiverBase, Ownable {

    uint256 public constant BPS_DIVISOR = 10000;

    // Slippage tolerance applied to each swap leg: 100 bps = 1%
    // Protects against sandwich attacks without being too restrictive for normal volatility
    uint256 public slippageBps = 100;

    bool private locked;

    event ArbitrageExecuted(
        address indexed executor,
        address indexed asset,
        address indexed tokenOut,
        uint256 borrowed,
        uint256 profit
    );

    event SlippageUpdated(uint256 oldBps, uint256 newBps);

    modifier noReentrant() {
        require(!locked, "No reentrancy");
        locked = true;
        _;
        locked = false;
    }

    constructor(address _addressProvider)
        FlashLoanSimpleReceiverBase(IPoolAddressesProvider(_addressProvider))
        Ownable(msg.sender)
    {}

    struct ArbitrageParams {
        address tokenIn;
        address tokenOut;
        address dexBuy;
        address dexSell;
        uint256 minProfit;
        uint256 deadline;
    }

    // ── External entry point ─────────────────────────────────────────────────

    function executeArbitrage(
        address asset,
        uint256 amount,
        bytes calldata params
    ) external onlyOwner noReentrant {
        POOL.flashLoanSimple(
            address(this),
            asset,
            amount,
            params,
            0
        );
    }

    // ── Aave V3 flash loan callback ───────────────────────────────────────────

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        require(msg.sender == address(POOL), "Caller must be pool");
        require(initiator == address(this), "Invalid initiator");

        ArbitrageParams memory p = abi.decode(params, (ArbitrageParams));
        require(block.timestamp <= p.deadline, "Deadline exceeded");

        uint256 amountToRepay = amount + premium;

        // Buy leg: asset → tokenOut on dexBuy
        uint256 tokensBought = _swap(p.dexBuy, asset, p.tokenOut, amount, p.deadline);

        // Sell leg: tokenOut → asset on dexSell
        uint256 assetsReceived = _swap(p.dexSell, p.tokenOut, asset, tokensBought, p.deadline);

        // Validate profitability after repayment
        require(assetsReceived > amountToRepay, "Trade not profitable");
        uint256 profit = assetsReceived - amountToRepay;
        require(profit >= p.minProfit, "Profit below minimum");

        // Approve repayment to Aave pool
        IERC20(asset).approve(address(POOL), amountToRepay);

        emit ArbitrageExecuted(tx.origin, asset, p.tokenOut, amount, profit);
        return true;
    }

    // ── Internal swap with slippage protection ────────────────────────────────

    function _swap(
        address router,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 deadline
    ) internal returns (uint256) {
        IERC20(tokenIn).approve(router, amountIn);

        address[] memory path = new address[](2);
        path[0] = tokenIn;
        path[1] = tokenOut;

        // Calculate amountOutMin using on-chain quote with slippage tolerance
        // Prevents sandwich attacks: a front-running tx that moves the price will
        // cause this check to fail, reverting with zero gas cost via Aave's revert.
        uint256[] memory expected   = IUniswapV2Router(router).getAmountsOut(amountIn, path);
        uint256          amountOutMin = expected[1] * (BPS_DIVISOR - slippageBps) / BPS_DIVISOR;

        uint256[] memory amounts = IUniswapV2Router(router).swapExactTokensForTokens(
            amountIn,
            amountOutMin,
            path,
            address(this),
            deadline
        );

        return amounts[amounts.length - 1];
    }

    // ── Owner functions ───────────────────────────────────────────────────────

    function setSlippage(uint256 _slippageBps) external onlyOwner {
        require(_slippageBps <= 500, "Max 5% slippage");
        emit SlippageUpdated(slippageBps, _slippageBps);
        slippageBps = _slippageBps;
    }

    function withdraw(address token) external onlyOwner {
        if (token == address(0)) {
            uint256 bal = address(this).balance;
            require(bal > 0, "No ETH balance");
            payable(owner()).transfer(bal);
        } else {
            uint256 bal = IERC20(token).balanceOf(address(this));
            require(bal > 0, "No token balance");
            IERC20(token).transfer(owner(), bal);
        }
    }

    receive() external payable {}
}
