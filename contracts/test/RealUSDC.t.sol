// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Usora} from "../src/Usora.sol";

interface IUSDC is IERC20 {
    function blacklister() external view returns (address);
    function blacklist(address) external;
}

/// The whole flow against Circle's USDC on a fork of Base. Skipped unless BASE_RPC_URL is set.
contract RealUSDCTest is Test {
    IUSDC constant USDC = IUSDC(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);

    function test_securedLoanInRealUSDC() public {
        string memory rpc = vm.envOr("BASE_RPC_URL", string(""));
        vm.skip(bytes(rpc).length == 0);
        vm.createSelectFork(rpc);

        Usora usora = new Usora(USDC);
        address lender = makeAddr("lender");
        address borrower = makeAddr("borrower");
        address friend = makeAddr("friend");
        deal(address(USDC), lender, 100e6);
        deal(address(USDC), borrower, 30e6);
        deal(address(USDC), friend, 100e6);

        Usora.Terms memory t = Usora.Terms(100e6, 110e6, 2, 30 days, 30e6, 100e6, 5e6);
        vm.startPrank(borrower);
        USDC.approve(address(usora), 30e6 + usora.maxOwed(t));
        uint256 id = usora.request(t, lender, "rent");
        vm.stopPrank();
        address payTo = usora.guaranteeAddress(id, friend);
        vm.prank(friend);
        USDC.transfer(payTo, 100e6);
        usora.guarantee(id, friend);
        vm.startPrank(lender);
        USDC.approve(address(usora), 100e6);
        usora.fund(id);
        vm.stopPrank();
        assertEq(USDC.balanceOf(borrower), 100e6);

        // The borrower gets frozen by Circle: the lender is still paid, from the deposit and the guarantor.
        address blacklister = USDC.blacklister();
        vm.prank(blacklister);
        USDC.blacklist(borrower);
        uint256 t0 = vm.getBlockTimestamp();
        for (uint256 d = 30; d <= 63; ++d) {
            vm.warp(t0 + d * 1 days);
            if (uint8(usora.get(id).status) == uint8(Usora.Status.Active)) usora.collect(id);
        }
        vm.warp(t0 + 64 days);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Repaid));
        assertEq(USDC.balanceOf(lender), 120e6); // 110 and two late fees
        assertEq(USDC.balanceOf(friend), 10e6); // what was left of the guarantee
    }
}
