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
 * @notice Simple flash loan arbitrage bot for Arbitrum (LOW GAS!)
 * @dev Optimized for small capital ($30-50)
 */
contract ArbitrumFlashLoanBot is FlashLoanSimpleReceiverBase, Ownable {
    
    // Arbitrum DEX Routers
    address public constant UNISWAP_V3 = 0xE592427A0AEce92De3Edee1F18E0157C05861564;
    address public constant SUSHISWAP = 0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506;
    
    uint256 public minProfitBps = 20; // 0.2%
    uint256 public constant BPS_DIVISOR = 10000;
    
    bool private locked;
    
    event ArbitrageExecuted(
        address indexed executor,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 borrowed,
        uint256 profit
    );
    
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
    
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        require(msg.sender == address(POOL), "Caller must be pool");
        require(initiator == address(this), "Invalid initiator");
        
        ArbitrageParams memory arbParams = abi.decode(params, (ArbitrageParams));
        
        uint256 amountToRepay = amount + premium;
        
        // Execute swaps
        uint256 tokensBought = _swap(
            arbParams.dexBuy,
            asset,
            arbParams.tokenOut,
            amount,
            arbParams.deadline
        );
        
        uint256 assetsReceived = _swap(
            arbParams.dexSell,
            arbParams.tokenOut,
            asset,
            tokensBought,
            arbParams.deadline
        );
        
        // Validate profitability
        require(assetsReceived > amountToRepay, "Not profitable");
        uint256 profit = assetsReceived - amountToRepay;
        require(profit >= arbParams.minProfit, "Profit too low");
        
        // Approve repayment
        IERC20(asset).approve(address(POOL), amountToRepay);
        
        emit ArbitrageExecuted(tx.origin, asset, arbParams.tokenOut, amount, profit);
        
        return true;
    }
    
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
        
        uint256[] memory amounts = IUniswapV2Router(router).swapExactTokensForTokens(
            amountIn,
            0,
            path,
            address(this),
            deadline
        );
        
        return amounts[amounts.length - 1];
    }
    
    function withdraw(address token) external onlyOwner {
        if (token == address(0)) {
            payable(owner()).transfer(address(this).balance);
        } else {
            uint256 balance = IERC20(token).balanceOf(address(this));
            require(balance > 0, "No balance");
            IERC20(token).transfer(owner(), balance);
        }
    }
    
    function setMinProfit(uint256 _minProfitBps) external onlyOwner {
        require(_minProfitBps <= 500, "Too high");
        minProfitBps = _minProfitBps;
    }
    
    receive() external payable {}
}

