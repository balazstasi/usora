// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title GuaranteeVault
/// @notice A payment address for one guarantor of one loan. Cloned to a predictable address, so money can be
///         sent there from any wallet or exchange before the clone exists. Only Usora can move it on.
contract GuaranteeVault {
    using SafeERC20 for IERC20;

    address public immutable usora = msg.sender;

    error OnlyUsora();

    function sweep(IERC20 token, address to, uint256 amount) external {
        if (msg.sender != usora) revert OnlyUsora();
        token.safeTransfer(to, amount);
    }
}
