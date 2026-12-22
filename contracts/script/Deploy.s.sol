// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Usora} from "../src/Usora.sol";

/// forge script script/Deploy.s.sol --rpc-url <base or base sepolia> --account <keystore> --broadcast --verify
/// Then put the printed address in web/src/lib/chain.ts.
contract Deploy is Script {
    function run() external {
        address token;
        if (block.chainid == 8453) token = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913; // Circle's USDC on Base
        else if (block.chainid == 84532) token = 0x2038523C5928C9e3f5BfFa49C7A055C738654F48; // tUSD
        else revert("unsupported chain");
        vm.broadcast();
        Usora usora = new Usora(IERC20(token));
        console.log("Usora", address(usora), "block", block.number);
    }
}
