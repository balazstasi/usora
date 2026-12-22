// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Usora} from "../src/Usora.sol";
import {GuaranteeVault} from "../src/GuaranteeVault.sol";
import {TestUSD} from "../src/TestUSD.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// Stands in for USDC, which can freeze accounts.
contract FreezableUSD is TestUSD {
    mapping(address => bool) public frozen;

    constructor() TestUSD(msg.sender) {}

    function freeze(address who, bool on) external {
        frozen[who] = on;
    }

    function _update(address from, address to, uint256 v) internal override {
        require(!frozen[from] && !frozen[to], "frozen");
        super._update(from, to, v);
    }
}

contract UsoraTest is Test {
    Usora usora;
    TestUSD usd;
    address lender = makeAddr("lender");
    address borrower = makeAddr("borrower");
    address stranger = makeAddr("stranger");
    uint256 linkKey = 0xC1A1;
    address linkSigner;

    function setUp() public {
        usd = new TestUSD(address(this));
        usora = new Usora(usd);
        linkSigner = vm.addr(linkKey);
        usd.mint(lender, 10_000e6);
        usd.mint(borrower, 1_000e6);
        vm.prank(lender);
        usd.approve(address(usora), type(uint256).max);
    }

    function _terms(uint128 principal, uint128 repay, uint32 n, uint64 interval)
        internal
        pure
        returns (Usora.Terms memory t)
    {
        t.principal = principal;
        t.totalRepay = repay;
        t.installments = n;
        t.interval = interval;
    }

    function _createLink(uint128 principal, uint128 repay, uint32 n, uint64 interval) internal returns (uint256) {
        Usora.Terms memory t = _terms(principal, repay, n, interval);
        vm.prank(lender);
        return usora.create(t, address(0), linkSigner, "rent");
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
        Usora.Terms memory t = _terms(50e6, 50e6, 1, 60);
        vm.prank(lender);
        uint256 id = usora.create(t, borrower, address(0), "");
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
        id = usora.request(_terms(100e6, 110e6, 2, 60), only, "laptop");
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
        Usora.Terms memory t = _terms(100e6, 110e6, 2, 60);
        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(Usora.AllowanceTooLow.selector, 110e6, 0));
        usora.request(t, address(0), "");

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

    // ---------------------------------------------------------------- deposits, guarantors, late fees

    address friend = makeAddr("friend");

    /// 100 lent, 110 back in 2 x 55, one a day (so one day of grace).
    function _secured(uint128 deposit, uint128 guaranteed, uint128 fee) internal returns (uint256 id) {
        Usora.Terms memory t = _terms(100e6, 110e6, 2, 1 days);
        (t.deposit, t.guarantee, t.lateFee) = (deposit, guaranteed, fee);
        vm.startPrank(borrower);
        usd.approve(address(usora), deposit + usora.maxOwed(t));
        id = usora.request(t, address(0), "bike");
        vm.stopPrank();
    }

    /// The guarantor only ever makes a plain transfer; a stranger's keeper does the rest.
    function _guarantee(uint256 id, uint256 amount) internal {
        address to = usora.guaranteeAddress(id, friend);
        usd.mint(address(this), amount);
        usd.transfer(to, amount);
        vm.prank(stranger);
        usora.guarantee(id, friend);
    }

    function _fund(uint256 id) internal {
        vm.prank(lender);
        usora.fund(id);
    }

    function _broke() internal {
        uint256 all = usd.balanceOf(borrower);
        vm.prank(borrower);
        usd.transfer(address(0xdead), all);
    }

    function _skip(uint256 t) internal {
        vm.warp(vm.getBlockTimestamp() + t);
    }

    function _record(address who) internal view returns (Usora.Record memory r) {
        (r.loans, r.repaid, r.onTime, r.late, r.overdue) = usora.records(who);
    }

    function test_depositIsLockedUpFrontAndReturned() public {
        uint256 id = _secured(40e6, 0, 0);
        assertEq(usd.balanceOf(borrower), 960e6);
        assertEq(usd.balanceOf(address(usora)), 40e6);
        _fund(id);
        _skip(2 days);
        assertEq(usora.collect(id), 2);
        assertEq(usd.balanceOf(address(usora)), 0);
        assertEq(usd.balanceOf(borrower), 990e6);
        assertEq(_record(borrower).onTime, 2);
    }

    function test_depositReturnedOnCancel() public {
        uint256 id = _secured(40e6, 0, 0);
        vm.prank(borrower);
        usora.cancel(id);
        assertEq(usd.balanceOf(borrower), 1_000e6);
    }

    function test_depositCoversMissOnlyAfterGrace() public {
        uint256 id = _secured(60e6, 0, 0);
        _fund(id);
        _broke();
        uint256 before = usd.balanceOf(lender);
        _skip(1 days);
        assertTrue(usora.isCollectable(id));
        assertEq(usora.collect(id), 0); // recorded, nothing seized
        assertEq(usora.get(id).depositLeft, 60e6);
        assertEq(_record(borrower).overdue, 1);
        assertFalse(usora.isCollectable(id)); // no pointless keeper transactions during grace
        _skip(1 days - 1);
        assertEq(usora.collect(id), 0);
        _skip(1);
        assertTrue(usora.isCollectable(id));
        assertEq(usora.collect(id), 1);
        assertEq(usd.balanceOf(lender), before + 55e6);
        assertEq(usora.get(id).depositLeft, 5e6);
        assertEq(_record(borrower).late, 1);
    }

    function test_depositCanBeRequiredByLender() public {
        Usora.Terms memory t = _terms(100e6, 110e6, 2, 1 days);
        t.deposit = 50e6;
        vm.prank(lender);
        uint256 id = usora.create(t, address(0), linkSigner, "");
        bytes memory sig = _sig(id, stranger);
        vm.startPrank(stranger); // has nothing to put down
        usd.approve(address(usora), 160e6);
        vm.expectRevert();
        usora.accept(id, sig);
        vm.stopPrank();
        _accept(id, borrower, 160e6);
        assertEq(usd.balanceOf(borrower), 1_050e6);
        assertEq(usora.get(id).depositLeft, 50e6);
    }

    function test_guarantorNeedsNothingButATransfer() public {
        uint256 id = _secured(0, 110e6, 0);
        vm.prank(lender);
        vm.expectRevert(Usora.NeedsGuarantor.selector);
        usora.fund(id);
        assertTrue(usora.needsGuarantor(id));

        _guarantee(id, 112e6); // sent a bit too much: the extra comes straight back
        assertEq(usd.balanceOf(friend), 2e6);
        assertEq(usora.get(id).guarantor, friend);
        assertFalse(usora.needsGuarantor(id));

        _fund(id);
        _broke();
        uint256 before = usd.balanceOf(lender);
        _skip(1 days);
        usora.collect(id);
        _skip(1 days);
        assertEq(usora.collect(id), 1); // first covered after grace, second is still within its own grace
        _skip(1 days);
        assertEq(usora.collect(id), 1);
        assertEq(usd.balanceOf(lender), before + 110e6);
        assertEq(uint8(usora.get(id).status), uint8(Usora.Status.Repaid));
        assertEq(_record(borrower).late, 2);
        assertEq(_record(borrower).overdue, 0);
        assertEq(usd.balanceOf(address(usora)), 0);
    }

    function test_guaranteeReturnedWhenRepaid() public {
        uint256 id = _secured(0, 50e6, 0);
        _guarantee(id, 50e6);
        _fund(id);
        _skip(2 days);
        usora.collect(id);
        assertEq(usd.balanceOf(friend), 50e6);
    }

    function test_shortGuaranteeWaitsForTheRest() public {
        uint256 id = _secured(0, 50e6, 0);
        address to = usora.guaranteeAddress(id, friend);
        usd.mint(to, 49e6);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Usora.GuaranteeTooLow.selector, 50e6, 49e6));
        usora.guarantee(id, friend);
        usd.mint(to, 1e6);
        vm.prank(stranger);
        usora.guarantee(id, friend);
        assertEq(usora.get(id).guaranteeLeft, 50e6);
    }

    function test_guaranteeRefunds() public {
        uint256 id = _secured(0, 50e6, 0);
        // short, and the guarantor changes their mind
        usd.mint(usora.guaranteeAddress(id, friend), 10e6);
        vm.prank(friend);
        usora.guarantee(id, friend);
        assertEq(usd.balanceOf(friend), 10e6);

        _guarantee(id, 50e6);
        // a second guarantor arrives too late: all of it goes back
        usd.mint(usora.guaranteeAddress(id, stranger), 50e6);
        usora.guarantee(id, stranger);
        assertEq(usd.balanceOf(stranger), 50e6);
        assertEq(usora.get(id).guarantor, friend);

        vm.prank(stranger);
        vm.expectRevert(Usora.OnlyGuarantor.selector);
        usora.withdrawGuarantee(id);
        vm.prank(friend);
        usora.withdrawGuarantee(id);
        assertEq(usd.balanceOf(friend), 60e6);
        assertTrue(usora.needsGuarantor(id));

        _guarantee(id, 50e6); // the same address works again
        _fund(id);
        vm.prank(friend);
        vm.expectRevert(abi.encodeWithSelector(Usora.WrongStatus.selector, Usora.Status.Active));
        usora.withdrawGuarantee(id);
        // money that lands after the fact is not trapped either
        usd.mint(usora.guaranteeAddress(id, friend), 7e6);
        usora.guarantee(id, friend);
        assertEq(usd.balanceOf(friend), 67e6);
    }

    function test_vaultOnlyObeysUsora() public {
        uint256 id = _secured(0, 50e6, 0);
        _guarantee(id, 50e6);
        address vault = usora.guaranteeAddress(id, friend);
        vm.prank(friend);
        vm.expectRevert(GuaranteeVault.OnlyUsora.selector);
        GuaranteeVault(vault).sweep(usd, friend, 0);

        TestUSD other = new TestUSD(address(this));
        other.mint(vault, 5e6);
        usora.rescue(id, friend, other);
        assertEq(other.balanceOf(friend), 5e6);
        vm.expectRevert(Usora.InvalidTerms.selector);
        usora.rescue(id, friend, usd);
    }

    function test_expiryRefundsEveryone() public {
        uint256 id = _secured(40e6, 50e6, 0);
        _guarantee(id, 50e6);
        uint256 offer = _createLink(100e6, 100e6, 1, 60);
        _skip(14 days);
        vm.prank(lender);
        vm.expectRevert(Usora.Expired.selector);
        usora.fund(id);
        uint256[] memory ids = usora.collectableIds(0, 10);
        assertEq(ids.length, 2);
        usora.collectMany(ids);
        assertEq(usd.balanceOf(borrower), 1_000e6);
        assertEq(usd.balanceOf(friend), 50e6);
        assertEq(usd.balanceOf(lender), 10_000e6);
        assertEq(uint8(usora.get(offer).status), uint8(Usora.Status.Cancelled));
        assertEq(usora.collectableIds(0, 10).length, 0);
    }

    function test_lateFeeAppliesOnceAfterGrace() public {
        uint256 id = _secured(0, 0, 5e6);
        _fund(id);
        _broke();
        _skip(1 days);
        usora.collect(id);
        usd.mint(borrower, 55e6); // back within the grace period: no fee
        assertEq(usora.owedNow(id), 55e6);
        _skip(1 hours);
        assertEq(usora.collect(id), 1);
        assertEq(usora.get(id).feesPaid, 0);
        assertEq(_record(borrower).onTime, 1);

        _skip(23 hours);
        usora.collect(id);
        _skip(5 days);
        assertEq(usora.owedNow(id), 60e6); // one flat fee, it does not grow
        usd.mint(borrower, 60e6);
        assertEq(usora.collect(id), 1);
        assertEq(usora.get(id).feesPaid, 5e6);
        assertEq(usora.get(id).repaid, 110e6);
        assertEq(_record(borrower).late, 1);
    }

    function test_slowKeeperNeverCostsAFee() public {
        uint256 id = _secured(20e6, 0, 5e6);
        _fund(id);
        _skip(30 days); // nobody collected for a month, but the borrower had the money all along
        assertEq(usora.collect(id), 2);
        assertEq(usora.get(id).feesPaid, 0);
        assertEq(_record(borrower).late, 0);
        // and if they don't have it, the clock only starts when that is seen
        id = _secured(20e6, 0, 5e6);
        _fund(id);
        _broke();
        _skip(30 days);
        usora.collect(id);
        assertEq(usora.owedNow(id), 55e6);
        assertEq(usora.get(id).depositLeft, 20e6);
    }

    function test_partialPaymentsAfterGrace() public {
        uint256 id = _secured(10e6, 20e6, 5e6);
        _guarantee(id, 20e6);
        _fund(id);
        _broke();
        _skip(1 days);
        usora.collect(id);
        _skip(1 days);
        usd.mint(borrower, 15e6);
        uint256 before = usd.balanceOf(lender);
        assertEq(usora.collect(id), 0); // 15 wallet + 10 deposit + 20 guarantor of 60
        assertEq(usd.balanceOf(lender), before + 45e6);
        assertEq(usora.owedNow(id), 15e6);
        assertFalse(usora.isCollectable(id));
        usd.mint(borrower, 1e6); // dust is left alone
        assertFalse(usora.isCollectable(id));
        usd.mint(borrower, 14e6);
        assertTrue(usora.isCollectable(id));
        assertEq(usora.collect(id), 1);
        Usora.Agreement memory a = usora.get(id);
        assertEq(a.repaid, 55e6);
        assertEq(a.feesPaid, 5e6);
        assertEq(a.partialPaid, 0);
    }

    function test_lateBorrowersCannotBorrowMore() public {
        uint256 pending = _secured(0, 0, 0);
        uint256 id = _secured(0, 0, 0);
        _fund(id);
        _broke();
        _skip(1 days);
        usora.collect(id);
        vm.prank(lender);
        vm.expectRevert(Usora.BorrowerIsLate.selector);
        usora.fund(pending);
        Usora.Terms memory t = _terms(1e6, 1e6, 1, 60);
        vm.startPrank(borrower);
        vm.expectRevert(Usora.BorrowerIsLate.selector);
        usora.request(t, address(0), "");
        vm.stopPrank();
        // catching up opens the door again
        usd.mint(borrower, 500e6);
        vm.startPrank(borrower);
        usd.approve(address(usora), 500e6);
        usora.payNext(id);
        usora.request(t, address(0), "");
        vm.stopPrank();
    }

    function test_termLimits() public {
        Usora.Terms memory t = _terms(100e6, 100e6, 2, 1 days);
        t.lateFee = 50e6 + 1;
        _expectBad(t);
        t = _terms(100e6, 100e6, 2, 1 days);
        t.deposit = 100e6 + 1;
        _expectBad(t);
        t = _terms(100e6, 100e6, 2, 1 days);
        t.guarantee = 100e6 + 1;
        _expectBad(t);
        t = _terms(100e6, 100e6, 2, 367 days);
        _expectBad(t);
    }

    function _expectBad(Usora.Terms memory t) internal {
        vm.prank(lender);
        vm.expectRevert(Usora.InvalidTerms.selector);
        usora.create(t, borrower, address(0), "");
    }

    function test_frozenAccountsDoNotBlockOthers() public {
        FreezableUSD f = new FreezableUSD();
        Usora u = new Usora(f);
        address[3] memory who = [lender, borrower, stranger];
        for (uint256 i; i < 3; ++i) {
            f.mint(who[i], 1_000e6);
            vm.prank(who[i]);
            f.approve(address(u), type(uint256).max);
        }
        Usora.Terms memory t = _terms(10e6, 10e6, 1, 60);
        t.guarantee = 10e6;
        uint256[] memory ids = new uint256[](2);
        for (uint256 i; i < 2; ++i) {
            vm.prank(who[i + 1]);
            ids[i] = u.request(t, address(0), "");
            f.mint(u.guaranteeAddress(ids[i], friend), 10e6);
            u.guarantee(ids[i], friend);
            vm.prank(lender);
            u.fund(ids[i]);
        }
        f.freeze(borrower, true);
        f.freeze(friend, true);
        _skip(60);
        assertEq(u.collectMany(ids), 1); // stranger pays, the frozen borrower is just late
        assertEq(u.undelivered(friend), 10e6); // guarantor payout waits instead of reverting the batch
        f.freeze(friend, false);
        vm.prank(friend);
        u.withdraw(friend);
        assertEq(f.balanceOf(friend), 10e6);
    }

    /// Whatever happens, the contract holds exactly what it says it holds and nobody is over-charged.
    function testFuzz_books(uint128 deposit, uint128 guaranteed, uint128 fee, uint256 seed) public {
        deposit = uint128(bound(deposit, 0, 110e6));
        guaranteed = uint128(bound(guaranteed, 0, 110e6));
        fee = uint128(bound(fee, 0, 55e6));
        uint256 lender0 = usd.balanceOf(lender);
        uint256 id = _secured(deposit, guaranteed, fee);
        if (guaranteed > 0) _guarantee(id, guaranteed);
        _fund(id);
        _broke();
        for (uint256 i; i < 14; ++i) {
            _skip(uint256(keccak256(abi.encode(seed, i, "t"))) % 2 days);
            usd.mint(borrower, uint256(keccak256(abi.encode(seed, i, "m"))) % 30e6);
            if (usora.isCollectable(id)) {
                bytes32 h0 = keccak256(abi.encode(usora.get(id)));
                usora.collect(id);
                assertTrue(keccak256(abi.encode(usora.get(id))) != h0, "keeper tx did nothing");
            }
            Usora.Agreement memory a = usora.get(id);
            assertEq(usd.balanceOf(address(usora)), uint256(a.depositLeft) + a.guaranteeLeft);
            assertLe(a.repaid, 110e6);
            assertLe(a.feesPaid, uint256(fee) * 2);
            assertEq(usd.balanceOf(lender), lender0 - 100e6 + a.repaid + a.feesPaid);
            assertEq(_record(borrower).overdue, a.missedSince == 0 ? 0 : 1);
        }
    }
}
