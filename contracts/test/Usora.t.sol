// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Usora} from "../src/Usora.sol";
import {TestUSD} from "../src/TestUSD.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract UsoraTest is Test {
    Usora usora;
    TestUSD usd;
    address lender = makeAddr("lender");
    address borrower = makeAddr("borrower");
    address stranger = makeAddr("stranger");
    uint256 linkKey = 0xC1A1;
    address linkSigner;

    function setUp() public {
        usora = new Usora();
        usd = new TestUSD(address(this));
        linkSigner = vm.addr(linkKey);
        usd.mint(lender, 10_000e6);
        usd.mint(borrower, 1_000e6);
        vm.prank(lender);
        usd.approve(address(usora), type(uint256).max);
    }

    function _createLink(uint128 principal, uint128 repay, uint32 n, uint64 interval) internal returns (uint256) {
        vm.prank(lender);
        return usora.create(address(usd), principal, repay, n, interval, address(0), linkSigner, "rent");
    }

    function _sig(uint256 id, address claimer) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(linkKey, usora.claimDigest(id, claimer));
        return abi.encodePacked(r, s, v);
    }

    function _accept(uint256 id, address who, uint256 allowance) internal {
        vm.startPrank(who);
        usd.approve(address(usora), allowance);
        usora.accept(id, _sig(id, who));
        vm.stopPrank();
    }

    function test_fullLifecycle_withInterest() public {
        uint256 id = _createLink(900e6, 990e6, 3, 1 days);
        assertEq(usd.balanceOf(address(usora)), 900e6);

        _accept(id, borrower, 990e6);
        assertEq(usd.balanceOf(borrower), 1_900e6);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Active));
        assertEq(usora.borrowedBy(borrower)[0], id);

        // nothing due yet
        assertEq(usora.collect(id), 0);

        vm.warp(vm.getBlockTimestamp() + 1 days);
        assertTrue(usora.isCollectable(id));
        vm.prank(stranger); // permissionless keeper
        assertEq(usora.collect(id), 1);
        assertEq(usd.balanceOf(lender), 10_000e6 - 900e6 + 330e6);

        // skip two periods: both get collected in one call
        vm.warp(vm.getBlockTimestamp() + 2 days);
        assertEq(usora.collect(id), 2);
        Usora.Agreement memory a = usora.get(id);
        assertEq(uint8(a.status), uint8(Usora.Status.Repaid));
        assertEq(a.repaid, 990e6);
        assertEq(usd.balanceOf(lender), 10_000e6 + 90e6);
        assertEq(usd.balanceOf(borrower), 1_000e6 - 90e6);
    }

    function test_roundingGoesToLastInstallment() public {
        uint256 id = _createLink(100e6, 100e6, 3, 60);
        assertEq(usora.installmentAmount(id, 0), 33_333_333);
        assertEq(usora.installmentAmount(id, 2), 33_333_334);
    }

    function test_claimSignatureBoundToCaller() public {
        uint256 id = _createLink(100e6, 100e6, 2, 60);
        bytes memory sigForBorrower = _sig(id, borrower);
        vm.startPrank(stranger);
        usd.approve(address(usora), 100e6);
        vm.expectRevert(Usora.BadClaimSignature.selector);
        usora.accept(id, sigForBorrower); // front-running with someone else's sig fails
        vm.stopPrank();
    }

    function test_acceptRequiresAllowanceForTotalRepay() public {
        uint256 id = _createLink(100e6, 120e6, 2, 60);
        vm.startPrank(borrower);
        usd.approve(address(usora), 100e6);
        bytes memory sig = _sig(id, borrower);
        vm.expectRevert(abi.encodeWithSelector(Usora.AllowanceTooLow.selector, 120e6, 100e6));
        usora.accept(id, sig);
        vm.stopPrank();
    }

    function test_fixedBorrower() public {
        vm.prank(lender);
        uint256 id = usora.create(address(usd), 50e6, 50e6, 1, 60, borrower, address(0), "");
        vm.prank(stranger);
        vm.expectRevert(Usora.NotRecipient.selector);
        usora.accept(id, "");
        vm.startPrank(borrower);
        usd.approve(address(usora), 50e6);
        usora.accept(id, "");
        vm.stopPrank();
        vm.warp(vm.getBlockTimestamp() + 60);
        usora.collect(id);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Repaid));
    }

    function test_missedInstallmentThenRecovered() public {
        uint256 id = _createLink(100e6, 100e6, 2, 60);
        _accept(id, borrower, 100e6);
        // borrower spends everything
        vm.prank(borrower);
        usd.transfer(stranger, 1_100e6);
        vm.warp(vm.getBlockTimestamp() + 60);
        assertEq(usora.collect(id), 0);
        assertEq(usora.get(id).paidCount, 0);
        // borrower gets money again, keeper catches up
        usd.mint(borrower, 100e6);
        vm.warp(vm.getBlockTimestamp() + 60);
        assertEq(usora.collect(id), 2);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Repaid));
    }

    function test_payNextEarly() public {
        uint256 id = _createLink(100e6, 100e6, 2, 1 days);
        _accept(id, borrower, 100e6);
        vm.prank(borrower);
        usora.payNext(id);
        assertEq(usora.get(id).paidCount, 1);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        assertEq(usora.collect(id), 0); // first due already prepaid
        vm.warp(vm.getBlockTimestamp() + 1 days);
        assertEq(usora.collect(id), 1);
    }

    function test_cancelBeforeAccept() public {
        uint256 id = _createLink(100e6, 100e6, 2, 60);
        vm.prank(stranger);
        vm.expectRevert(Usora.OnlyLender.selector);
        usora.cancel(id);
        vm.prank(lender);
        usora.cancel(id);
        assertEq(usd.balanceOf(lender), 10_000e6);
        vm.startPrank(borrower);
        usd.approve(address(usora), 100e6);
        bytes memory sig = _sig(id, borrower);
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Cancelled));
        usora.accept(id, sig);
        vm.stopPrank();
    }

    function test_collectableIdsAndCollectMany() public {
        uint256 a = _createLink(10e6, 10e6, 1, 60);
        uint256 b = _createLink(10e6, 10e6, 1, 120);
        _createLink(10e6, 10e6, 1, 60); // never accepted
        _accept(a, borrower, 10e6);
        _accept(b, borrower, 20e6);
        vm.warp(vm.getBlockTimestamp() + 60);
        uint256[] memory ids = usora.collectableIds(0, 100);
        assertEq(ids.length, 1);
        assertEq(ids[0], a);
        vm.warp(vm.getBlockTimestamp() + 60);
        ids = usora.collectableIds(0, 100);
        assertEq(ids.length, 2);
        assertEq(usora.collectMany(ids), 2);
    }

    function test_faucetCooldown() public {
        vm.startPrank(stranger);
        usd.faucet();
        vm.expectRevert();
        usd.faucet();
        vm.warp(vm.getBlockTimestamp() + 10 minutes);
        usd.faucet();
        assertEq(usd.balanceOf(stranger), 2_000e6);
    }

    function testFuzz_installmentsSumToTotal(uint128 total, uint32 n) public {
        n = uint32(bound(n, 1, 120));
        total = uint128(bound(total, n, 1e30));
        usd.mint(lender, 1);
        uint256 id = _createLink(1, total, n, 60);
        uint256 sum;
        for (uint32 i; i < n; ++i) sum += usora.installmentAmount(id, i);
        assertEq(sum, total);
    }

    function _request(address from, address only) internal returns (uint256 id) {
        vm.startPrank(from);
        usd.approve(address(usora), 110e6);
        id = usora.request(address(usd), 100e6, 110e6, 2, 60, only, "laptop");
        vm.stopPrank();
    }

    function test_requestFundedAndRepaid() public {
        uint256 id = _request(borrower, address(0));
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Requested));
        assertEq(usora.borrowedBy(borrower)[0], id);
        assertFalse(usora.isCollectable(id));

        vm.prank(lender);
        usora.fund(id);
        assertEq(usd.balanceOf(borrower), 1_100e6);
        assertEq(usd.balanceOf(address(usora)), 0);
        assertEq(usora.get(id).lender, lender);
        assertEq(usora.lentBy(lender)[0], id);

        vm.warp(vm.getBlockTimestamp() + 120);
        assertEq(usora.collect(id), 2);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Repaid));
        assertEq(usd.balanceOf(lender), 10_010e6);
    }

    function test_requestGuards() public {
        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(Usora.AllowanceTooLow.selector, 110e6, 0));
        usora.request(address(usd), 100e6, 110e6, 2, 60, address(0), "");

        uint256 id = _request(borrower, lender);
        assertEq(usora.lentBy(lender).length, 1);
        vm.prank(stranger);
        vm.expectRevert(Usora.OnlyLender.selector);
        usora.fund(id);
        vm.prank(borrower);
        vm.expectRevert(Usora.NotRecipient.selector);
        usora.fund(id);
        // a request can't be "accepted", and can't be collected before it is funded
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Requested));
        usora.accept(id, "");
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Requested));
        usora.collect(id);

        vm.prank(lender);
        usora.fund(id);
        assertEq(usora.lentBy(lender).length, 1); // not listed twice
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Active));
        usora.fund(id);
    }

    function test_fundFailsIfBorrowerRevokedApproval() public {
        uint256 id = _request(borrower, address(0));
        vm.prank(borrower);
        usd.approve(address(usora), 0);
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(Usora.AllowanceTooLow.selector, 110e6, 0));
        usora.fund(id);
    }

    function test_onlyBorrowerCancelsRequest() public {
        uint256 id = _request(borrower, lender);
        vm.prank(lender);
        vm.expectRevert(Usora.OnlyBorrower.selector);
        usora.cancel(id);
        vm.prank(borrower);
        usora.cancel(id);
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Cancelled));
        usora.fund(id);
    }
}
