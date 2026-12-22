// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {GuaranteeVault} from "./GuaranteeVault.sol";

/// @title Usora: send money now, get it back in installments.
/// @notice A lender escrows `principal`. The recipient receives it only by accepting the
///         agreement, which requires authorising the contract to collect `totalRepay` in
///         `installments` equal parts, one every `interval` seconds after acceptance.
///         It also works the other way round: a borrower posts a request with a payback plan
///         and whoever funds it becomes the lender.
///         Anyone (a keeper, the lender, the borrower) can trigger collection of due installments.
///
///         A plan can be backed in three optional ways:
///         - deposit:   the borrower's own money, locked here until the plan is repaid
///         - guarantee: someone else's money, locked here until the plan is repaid
///         - lateFee:   a flat extra for each installment that is still unpaid after the grace period
///         When an installment is missed and the grace period has passed, it is taken from the
///         borrower's wallet, then the deposit, then the guarantee.
contract Usora is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Open, // funded, waiting for the recipient to accept
        Active, // accepted, installments running
        Repaid, // all installments collected
        Cancelled, // withdrawn or expired before the other side said yes
        Requested // borrower asked, waiting for a lender to fund it
    }

    struct Terms {
        uint128 principal;
        uint128 totalRepay;
        uint32 installments;
        uint64 interval;
        uint128 deposit; // borrower locks this up front, 0 for none
        uint128 guarantee; // a guarantor locks this before the money moves, 0 for none
        uint128 lateFee; // per missed installment, 0 for none
    }

    struct Agreement {
        address lender;
        address borrower; // fixed recipient, or set on accept when using a claim link
        address claimSigner; // ephemeral key embedded in the claim link (zero if borrower is fixed)
        address guarantor; // where the guarantee goes back to, zero until someone guarantees
        Terms terms;
        uint128 repaid; // of totalRepay, late fees not included
        uint128 feesPaid;
        uint128 partialPaid; // towards the current installment (fee included)
        uint128 depositLeft; // held here right now
        uint128 guaranteeLeft; // held here right now
        uint32 paidCount;
        uint64 createdAt;
        uint64 acceptedAt;
        uint64 missedSince; // first time collection failed since the borrower was last up to date
        Status status;
        string note;
    }

    /// @notice A borrower's history. Payments covered by a deposit or guarantor count as late.
    struct Record {
        uint32 loans;
        uint32 repaid;
        uint32 onTime;
        uint32 late;
        uint32 overdue; // plans that are behind right now
    }

    uint256 public constant MAX_INSTALLMENTS = 120;
    uint256 public constant MIN_INTERVAL = 60; // 1 minute, so the flow is testable live
    uint256 public constant MAX_INTERVAL = 366 days;
    uint256 public constant MAX_GRACE = 3 days;
    uint256 public constant OFFER_TTL = 14 days; // unanswered offers and requests are refunded after this

    /// @notice The one dollar token this deployment works with (USDC, or tUSD on testnet).
    IERC20 public immutable token;
    address public immutable vaultImplementation;

    Agreement[] internal _agreements;
    mapping(address => uint256[]) internal _lent;
    mapping(address => uint256[]) internal _borrowed;
    mapping(address => Record) public records;
    /// @notice Payouts that could not be delivered (e.g. a frozen USDC account). See `withdraw`.
    mapping(address => uint256) public undelivered;

    event Created(uint256 indexed id, address indexed lender, address indexed borrower, Terms terms);
    event Requested(uint256 indexed id, address indexed borrower, address indexed lender, Terms terms);
    event Guaranteed(uint256 indexed id, address indexed guarantor, uint256 amount);
    event GuaranteeWithdrawn(uint256 indexed id, address indexed guarantor, uint256 amount);
    event Funded(uint256 indexed id, address indexed lender, uint64 acceptedAt);
    event Accepted(uint256 indexed id, address indexed borrower, uint64 acceptedAt);
    event Cancelled(uint256 indexed id);
    /// @param payer the borrower, or this contract when it came from the deposit, or the guarantor
    event Paid(uint256 indexed id, uint32 indexed number, uint256 amount, address payer);
    event InstallmentPaid(uint256 indexed id, uint32 indexed number, bool late);
    event InstallmentMissed(uint256 indexed id, uint32 indexed number, uint256 amount);
    event Repaid(uint256 indexed id);
    event Undelivered(address indexed to, uint256 amount);

    error InvalidTerms();
    error NotFound();
    error WrongStatus(Status status);
    error NotRecipient();
    error BadClaimSignature();
    error AllowanceTooLow(uint256 required, uint256 actual);
    error OnlyLender();
    error OnlyBorrower();
    error OnlyGuarantor();
    error NeedsGuarantor();
    error GuaranteeTooLow(uint256 required, uint256 actual);
    error BorrowerIsLate();
    error Expired();
    error NothingToWithdraw();

    constructor(IERC20 token_) {
        token = token_;
        vaultImplementation = address(new GuaranteeVault());
    }

    // ---------------------------------------------------------------- create / cancel

    /// @param borrower    fixed recipient, or address(0) to use a claim link
    /// @param claimSigner public address of the claim-link key (required if borrower == 0)
    function create(Terms calldata terms, address borrower, address claimSigner, string calldata note)
        external
        nonReentrant
        returns (uint256 id)
    {
        if (borrower == address(0) && claimSigner == address(0)) revert InvalidTerms();
        if (borrower == msg.sender) revert InvalidTerms();

        id = _open(terms, note, Status.Open);
        Agreement storage a = _agreements[id];
        a.lender = msg.sender;
        a.borrower = borrower;
        a.claimSigner = borrower == address(0) ? claimSigner : address(0);
        _lent[msg.sender].push(id);
        if (borrower != address(0)) _borrowed[borrower].push(id);

        token.safeTransferFrom(msg.sender, address(this), terms.principal);
        emit Created(id, msg.sender, borrower, terms);
    }

    /// @notice Withdraw an offer nobody accepted, or a request nobody funded.
    function cancel(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (a.status == Status.Requested) {
            if (msg.sender != a.borrower) revert OnlyBorrower();
        } else {
            if (msg.sender != a.lender) revert OnlyLender();
            if (a.status != Status.Open) revert WrongStatus(a.status);
        }
        _unwind(id, a);
    }

    function _open(Terms calldata t, string calldata note, Status status) internal returns (uint256 id) {
        if (
            t.principal == 0 || t.installments == 0 || t.installments > MAX_INSTALLMENTS
                || t.totalRepay < t.installments || t.interval < MIN_INTERVAL || t.interval > MAX_INTERVAL
                || t.lateFee > t.totalRepay / t.installments || t.deposit > maxOwed(t) || t.guarantee > maxOwed(t)
                || bytes(note).length > 140
        ) revert InvalidTerms();

        id = _agreements.length;
        Agreement storage a = _agreements.push();
        a.terms = t;
        a.createdAt = uint64(block.timestamp);
        a.status = status;
        a.note = note;
    }

    /// @dev Nobody said yes: everyone gets their own money back.
    function _unwind(uint256 id, Agreement storage a) internal {
        bool open = a.status == Status.Open;
        a.status = Status.Cancelled;
        if (open) _send(a.lender, a.terms.principal);
        _releaseSecurity(a);
        emit Cancelled(id);
    }

    function _releaseSecurity(Agreement storage a) internal {
        (uint256 deposit, uint256 guaranteed) = (a.depositLeft, a.guaranteeLeft);
        (a.depositLeft, a.guaranteeLeft) = (0, 0);
        _send(a.borrower, deposit);
        _send(a.guarantor, guaranteed);
    }

    // ---------------------------------------------------------------- request / fund

    /// @notice Ask for money with a promise to pay it back. Posting the request is the borrower's
    ///         consent to the terms, so funding it starts the plan straight away.
    ///         The deposit, if any, is locked now so the lender can see it is really there.
    /// @param lender the only wallet allowed to fund it, or address(0) for anyone
    function request(Terms calldata terms, address lender, string calldata note)
        external
        nonReentrant
        returns (uint256 id)
    {
        if (lender == msg.sender) revert InvalidTerms();
        id = _open(terms, note, Status.Requested);
        Agreement storage a = _agreements[id];
        a.lender = lender;
        a.borrower = msg.sender;
        _borrowed[msg.sender].push(id);
        if (lender != address(0)) _lent[lender].push(id);

        _lockDeposit(a);
        _checkBorrower(a);
        emit Requested(id, msg.sender, lender, terms);
    }

    /// @notice Fund a request. The principal goes straight from the caller to the borrower.
    function fund(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (a.status != Status.Requested) revert WrongStatus(a.status);
        if (msg.sender == a.borrower) revert NotRecipient();
        if (a.lender == address(0)) {
            a.lender = msg.sender;
            _lent[msg.sender].push(id);
        } else if (msg.sender != a.lender) {
            revert OnlyLender();
        }
        _activate(a);
        token.safeTransferFrom(msg.sender, a.borrower, a.terms.principal);
        emit Funded(id, msg.sender, a.acceptedAt);
    }

    function _lockDeposit(Agreement storage a) internal {
        uint128 deposit = a.terms.deposit;
        if (deposit == 0) return;
        a.depositLeft = deposit;
        token.safeTransferFrom(a.borrower, address(this), deposit);
    }

    /// @dev The borrower is up to date elsewhere and has authorised everything this plan could cost.
    function _checkBorrower(Agreement storage a) internal view {
        if (records[a.borrower].overdue > 0) revert BorrowerIsLate();
        uint256 required = maxOwed(a.terms);
        uint256 allowance = token.allowance(a.borrower, address(this));
        if (allowance < required) revert AllowanceTooLow(required, allowance);
    }

    function _activate(Agreement storage a) internal {
        if (block.timestamp >= a.createdAt + OFFER_TTL) revert Expired();
        if (a.guaranteeLeft < a.terms.guarantee) revert NeedsGuarantor();
        _checkBorrower(a);
        a.status = Status.Active;
        a.acceptedAt = uint64(block.timestamp);
        records[a.borrower].loans += 1;
    }

    // ---------------------------------------------------------------- accept

    /// @notice Digest the claim-link key signs to hand the agreement to `claimer`.
    function claimDigest(uint256 id, address claimer) public view returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("usora.claim", block.chainid, address(this), id, claimer))
        );
    }

    /// @notice Accept the terms and receive the principal. The caller must already have
    ///         approved this contract for the deposit plus `maxOwed`.
    /// @param claimSig signature from the claim-link key over `claimDigest(id, msg.sender)`
    ///        (ignored when the agreement names a fixed borrower)
    function accept(uint256 id, bytes calldata claimSig) external nonReentrant {
        Agreement storage a = _get(id);
        if (a.status != Status.Open) revert WrongStatus(a.status);
        if (msg.sender == a.lender) revert NotRecipient();

        if (a.borrower == address(0)) {
            (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(claimDigest(id, msg.sender), claimSig);
            if (err != ECDSA.RecoverError.NoError || signer != a.claimSigner) revert BadClaimSignature();
            a.borrower = msg.sender;
            _borrowed[msg.sender].push(id);
        } else if (msg.sender != a.borrower) {
            revert NotRecipient();
        }

        _lockDeposit(a);
        _activate(a);
        token.safeTransfer(msg.sender, a.terms.principal);
        emit Accepted(id, msg.sender, a.acceptedAt);
    }

    // ---------------------------------------------------------------- guarantee

    /// @notice Where to send the guarantee for agreement `id`. Works from any wallet or exchange: the address
    ///         itself encodes `refundTo`, the only place this money can go other than to the lender.
    function guaranteeAddress(uint256 id, address refundTo) public view returns (address) {
        return Clones.predictDeterministicAddress(vaultImplementation, _salt(id, refundTo));
    }

    /// @notice Lock in a guarantee that was sent to `guaranteeAddress(id, refundTo)`. Callable by anyone.
    ///         Whatever is not needed goes straight back to `refundTo`; if the agreement no longer needs a
    ///         guarantor, that is all of it.
    function guarantee(uint256 id, address refundTo) external nonReentrant {
        Agreement storage a = _get(id);
        GuaranteeVault vault = _vault(id, refundTo);
        uint256 balance = token.balanceOf(address(vault));
        uint128 required = a.terms.guarantee;

        if (needsGuarantor(id)) {
            if (balance >= required) {
                a.guarantor = refundTo;
                a.guaranteeLeft = required;
                balance -= required;
                vault.sweep(token, address(this), required);
                emit Guaranteed(id, refundTo, required);
            } else if (msg.sender != refundTo) {
                // Leave a short payment where it is, so the rest can still be added.
                revert GuaranteeTooLow(required, balance);
            }
        }
        if (balance > 0) vault.sweep(token, refundTo, balance);
    }

    /// @notice Back out before the money has moved.
    function withdrawGuarantee(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (a.status != Status.Open && a.status != Status.Requested) revert WrongStatus(a.status);
        if (msg.sender != a.guarantor) revert OnlyGuarantor();
        uint256 amount = a.guaranteeLeft;
        a.guaranteeLeft = 0;
        a.guarantor = address(0);
        _send(msg.sender, amount);
        emit GuaranteeWithdrawn(id, msg.sender, amount);
    }

    /// @notice Return a different token that was sent to a guarantee address by mistake.
    function rescue(uint256 id, address refundTo, IERC20 other) external nonReentrant {
        if (address(other) == address(token)) revert InvalidTerms();
        _vault(id, refundTo).sweep(other, refundTo, other.balanceOf(guaranteeAddress(id, refundTo)));
    }

    function needsGuarantor(uint256 id) public view returns (bool) {
        Agreement storage a = _get(id);
        return (a.status == Status.Open || a.status == Status.Requested) && !_expired(a)
            && a.guaranteeLeft < a.terms.guarantee;
    }

    function _salt(uint256 id, address refundTo) internal pure returns (bytes32) {
        return keccak256(abi.encode(id, refundTo));
    }

    function _vault(uint256 id, address refundTo) internal returns (GuaranteeVault) {
        if (refundTo == address(0) || refundTo == address(this) || refundTo == address(token)) revert InvalidTerms();
        address vault = guaranteeAddress(id, refundTo);
        if (vault.code.length == 0) Clones.cloneDeterministic(vaultImplementation, _salt(id, refundTo));
        return GuaranteeVault(vault);
    }

    // ---------------------------------------------------------------- repayments

    /// @notice Collect every installment that is due and payable. Never reverts for
    ///         "borrower can't pay", so keepers can batch safely.
    /// @return collected number of installments completed
    function collect(uint256 id) public nonReentrant returns (uint32 collected) {
        Agreement storage a = _get(id);
        if (a.status != Status.Active) revert WrongStatus(a.status);
        return _collect(id, a);
    }

    /// @notice Keeper entry point: collects what is due and refunds offers that expired unanswered.
    function collectMany(uint256[] calldata ids) external nonReentrant returns (uint32 total) {
        for (uint256 i; i < ids.length; ++i) {
            if (ids[i] >= _agreements.length) continue;
            Agreement storage a = _agreements[ids[i]];
            if (a.status == Status.Active) total += _collect(ids[i], a);
            else if (_expired(a)) _unwind(ids[i], a);
        }
    }

    /// @notice Borrower pays the next installment now, ahead of schedule or to catch up.
    function payNext(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (msg.sender != a.borrower) revert OnlyBorrower();
        if (a.status != Status.Active) revert WrongStatus(a.status);
        uint256 amount = _owed(a);
        token.safeTransferFrom(msg.sender, a.lender, amount);
        _credit(id, a, amount, msg.sender);
        _clearIfCaughtUp(a);
    }

    function _collect(uint256 id, Agreement storage a) internal returns (uint32 collected) {
        uint32 due = _dueCount(a);
        while (a.paidCount < due) {
            uint256 owed = _owed(a);
            uint256 have = _spendable(a.borrower);
            if (have < owed || !_pull(id, a, owed)) {
                // First miss: start the clock. Nothing extra is charged or seized until the grace period is over.
                if (a.missedSince == 0) {
                    a.missedSince = uint64(block.timestamp);
                    records[a.borrower].overdue += 1;
                    emit InstallmentMissed(id, a.paidCount + 1, owed);
                }
                if (!_pastGrace(a)) break;

                if (have >= _minPartial(a)) {
                    uint256 part = Math.min(have, owed);
                    if (_pull(id, a, part)) owed -= part;
                }
                uint256 fromDeposit = Math.min(a.depositLeft, owed);
                if (fromDeposit > 0) {
                    a.depositLeft -= uint128(fromDeposit);
                    owed -= fromDeposit;
                    _send(a.lender, fromDeposit);
                    _credit(id, a, fromDeposit, address(this));
                }
                uint256 fromGuarantor = Math.min(a.guaranteeLeft, owed);
                if (fromGuarantor > 0) {
                    a.guaranteeLeft -= uint128(fromGuarantor);
                    owed -= fromGuarantor;
                    _send(a.lender, fromGuarantor);
                    _credit(id, a, fromGuarantor, a.guarantor);
                }
                if (owed > 0) break;
            }
            collected++;
        }
        _clearIfCaughtUp(a);
    }

    /// @dev Move money from the borrower to the lender; false (and no effect) if the token refuses.
    function _pull(uint256 id, Agreement storage a, uint256 amount) internal returns (bool) {
        if (!token.trySafeTransferFrom(a.borrower, a.lender, amount)) return false;
        _credit(id, a, amount, a.borrower);
        return true;
    }

    /// @dev Book `amount` towards the current installment, which it never exceeds.
    function _credit(uint256 id, Agreement storage a, uint256 amount, address payer) internal {
        uint32 index = a.paidCount;
        uint256 base = _installmentAmount(a.terms, index);
        bool late = _pastGrace(a);
        uint256 toBase = Math.min(amount, base - Math.min(a.partialPaid, base));
        a.repaid += uint128(toBase);
        a.feesPaid += uint128(amount - toBase);
        a.partialPaid += uint128(amount);
        emit Paid(id, index + 1, amount, payer);

        if (a.partialPaid < base + (late ? a.terms.lateFee : 0)) return;
        a.partialPaid = 0;
        a.paidCount = index + 1;
        Record storage r = records[a.borrower];
        if (late) r.late += 1;
        else r.onTime += 1;
        emit InstallmentPaid(id, index + 1, late);

        if (a.paidCount == a.terms.installments) {
            a.status = Status.Repaid;
            r.repaid += 1;
            _releaseSecurity(a);
            emit Repaid(id);
        }
    }

    function _clearIfCaughtUp(Agreement storage a) internal {
        if (a.missedSince != 0 && a.paidCount >= _dueCount(a)) {
            a.missedSince = 0;
            records[a.borrower].overdue -= 1;
        }
    }

    /// @dev Pay out from this contract. One frozen account must not block everyone else's money.
    function _send(address to, uint256 amount) internal {
        if (amount == 0) return;
        if (!token.trySafeTransfer(to, amount)) {
            undelivered[to] += amount;
            emit Undelivered(to, amount);
        }
    }

    /// @notice Collect a payout that could not be delivered earlier.
    function withdraw(address to) external nonReentrant {
        uint256 amount = undelivered[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        undelivered[msg.sender] = 0;
        token.safeTransfer(to, amount);
    }

    // ---------------------------------------------------------------- views

    /// @notice The most a plan can cost the borrower: every installment, each with a late fee.
    function maxOwed(Terms memory t) public pure returns (uint256) {
        return uint256(t.totalRepay) + uint256(t.lateFee) * t.installments;
    }

    /// @notice How long a missed installment may stay unpaid before the fee and the security apply.
    function graceOf(uint64 interval) public pure returns (uint256) {
        return Math.min(interval, MAX_GRACE);
    }

    /// @notice Amount of installment `index` (0-based). The last one absorbs rounding.
    function installmentAmount(uint256 id, uint32 index) public view returns (uint256) {
        return _installmentAmount(_get(id).terms, index);
    }

    /// @notice What is left to pay of the current installment, late fee included if it applies.
    function owedNow(uint256 id) external view returns (uint256) {
        Agreement storage a = _get(id);
        return a.status == Status.Active ? _owed(a) : 0;
    }

    /// @notice Due date of installment `index` (0-based); 0 before acceptance.
    function dueDate(uint256 id, uint32 index) public view returns (uint64) {
        Agreement storage a = _get(id);
        return a.acceptedAt == 0 ? 0 : uint64(_dueDate(a, index));
    }

    /// @notice How many installments are due by now (paid or not).
    function dueCount(uint256 id) public view returns (uint32) {
        return _dueCount(_get(id));
    }

    /// @notice True when a keeper transaction would change something: money can be collected, a miss needs
    ///         recording, or an unanswered offer has expired. A borrower who simply has nothing is not "collectable".
    function isCollectable(uint256 id) public view returns (bool) {
        Agreement storage a = _get(id);
        if (a.status != Status.Active) return _expired(a);
        if (a.paidCount >= _dueCount(a)) return false;
        if (a.missedSince == 0) return true;
        uint256 have = _spendable(a.borrower);
        if (have >= _owed(a)) return true;
        return _pastGrace(a) && (a.depositLeft > 0 || a.guaranteeLeft > 0 || have >= _minPartial(a));
    }

    function get(uint256 id) external view returns (Agreement memory) {
        return _get(id);
    }

    function count() external view returns (uint256) {
        return _agreements.length;
    }

    function lentBy(address user) external view returns (uint256[] memory) {
        return _lent[user];
    }

    function borrowedBy(address user) external view returns (uint256[] memory) {
        return _borrowed[user];
    }

    /// @notice Ids in [from, to) that need the keeper now.
    function collectableIds(uint256 from, uint256 to) external view returns (uint256[] memory ids) {
        if (to > _agreements.length) to = _agreements.length;
        uint256[] memory tmp = new uint256[](to > from ? to - from : 0);
        uint256 n;
        for (uint256 i = from; i < to; ++i) {
            if (isCollectable(i)) tmp[n++] = i;
        }
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) ids[i] = tmp[i];
    }

    function _installmentAmount(Terms storage t, uint32 index) internal view returns (uint256) {
        uint256 base = t.totalRepay / t.installments;
        return index == t.installments - 1 ? t.totalRepay - base * (t.installments - 1) : base;
    }

    function _owed(Agreement storage a) internal view returns (uint256) {
        return _installmentAmount(a.terms, a.paidCount) + (_pastGrace(a) ? a.terms.lateFee : 0) - a.partialPaid;
    }

    function _dueDate(Agreement storage a, uint32 index) internal view returns (uint256) {
        return a.acceptedAt + uint256(a.terms.interval) * (uint256(index) + 1);
    }

    function _dueCount(Agreement storage a) internal view returns (uint32) {
        if (a.acceptedAt == 0) return 0;
        return uint32(Math.min((block.timestamp - a.acceptedAt) / a.terms.interval, a.terms.installments));
    }

    /// @dev The grace period of the current installment runs from its due date, or from when a miss was first
    ///      recorded if that is later. A slow keeper can therefore never cost the borrower a fee.
    function _pastGrace(Agreement storage a) internal view returns (bool) {
        if (a.missedSince == 0) return false;
        return block.timestamp >= Math.max(_dueDate(a, a.paidCount), a.missedSince) + graceOf(a.terms.interval);
    }

    function _spendable(address borrower) internal view returns (uint256) {
        return Math.min(token.balanceOf(borrower), token.allowance(borrower, address(this)));
    }

    /// @dev Don't let a keeper chase dust: a late borrower's wallet is drawn on from 5% of an installment.
    function _minPartial(Agreement storage a) internal view returns (uint256) {
        return a.terms.totalRepay / a.terms.installments / 20 + 1;
    }

    function _expired(Agreement storage a) internal view returns (bool) {
        return (a.status == Status.Open || a.status == Status.Requested)
            && block.timestamp >= a.createdAt + OFFER_TTL;
    }

    function _get(uint256 id) internal view returns (Agreement storage) {
        if (id >= _agreements.length) revert NotFound();
        return _agreements[id];
    }
}
