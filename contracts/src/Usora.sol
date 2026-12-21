// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Usora: send money now, get it back in installments.
/// @notice A lender escrows `principal`. The recipient receives it only by accepting the
///         agreement, which requires authorising the contract to collect `totalRepay` in
///         `installments` equal parts, one every `interval` seconds after acceptance.
///         It also works the other way round: a borrower posts a request with a payback plan
///         and whoever funds it becomes the lender.
///         Anyone (a keeper, the lender, the borrower) can trigger collection of due installments.
contract Usora is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Open, // funded, waiting for the recipient to accept
        Active, // accepted, installments running
        Repaid, // all installments collected
        Cancelled, // creator withdrew before the other side said yes
        Requested // borrower asked, waiting for a lender to fund it
    }

    struct Agreement {
        address lender;
        address borrower; // fixed recipient, or set on accept when using a claim link
        address claimSigner; // ephemeral key embedded in the claim link (zero if borrower is fixed)
        address token;
        uint128 principal;
        uint128 totalRepay;
        uint128 repaid;
        uint32 installments;
        uint32 paidCount;
        uint64 interval;
        uint64 createdAt;
        uint64 acceptedAt;
        Status status;
        string note;
    }

    uint256 public constant MAX_INSTALLMENTS = 120;
    uint256 public constant MIN_INTERVAL = 60; // 1 minute, so the flow is testable live

    Agreement[] internal _agreements;
    mapping(address => uint256[]) internal _lent;
    mapping(address => uint256[]) internal _borrowed;

    event Created(
        uint256 indexed id,
        address indexed lender,
        address indexed borrower,
        address token,
        uint256 principal,
        uint256 totalRepay,
        uint32 installments,
        uint64 interval
    );
    event Requested(
        uint256 indexed id,
        address indexed borrower,
        address indexed lender,
        address token,
        uint256 principal,
        uint256 totalRepay,
        uint32 installments,
        uint64 interval
    );
    event Funded(uint256 indexed id, address indexed lender, uint64 acceptedAt);
    event Accepted(uint256 indexed id, address indexed borrower, uint64 acceptedAt);
    event Cancelled(uint256 indexed id);
    event InstallmentPaid(uint256 indexed id, uint32 indexed number, uint256 amount, address payer);
    event InstallmentMissed(uint256 indexed id, uint32 indexed number, uint256 amount);
    event Repaid(uint256 indexed id);

    error InvalidTerms();
    error NotFound();
    error WrongStatus(Status status);
    error NotRecipient();
    error BadClaimSignature();
    error AllowanceTooLow(uint256 required, uint256 actual);
    error OnlyLender();
    error OnlyBorrower();
    error NothingDue();

    // ---------------------------------------------------------------- create / cancel

    /// @param borrower    fixed recipient, or address(0) to use a claim link
    /// @param claimSigner public address of the claim-link key (required if borrower == 0)
    function create(
        address token,
        uint128 principal,
        uint128 totalRepay,
        uint32 installments,
        uint64 interval,
        address borrower,
        address claimSigner,
        string calldata note
    ) external nonReentrant returns (uint256 id) {
        _checkTerms(token, principal, totalRepay, installments, interval, note);
        if (borrower == address(0) && claimSigner == address(0)) revert InvalidTerms();
        if (borrower == msg.sender) revert InvalidTerms();

        IERC20(token).safeTransferFrom(msg.sender, address(this), principal);

        id = _agreements.length;
        _agreements.push(
            Agreement({
                lender: msg.sender,
                borrower: borrower,
                claimSigner: borrower == address(0) ? claimSigner : address(0),
                token: token,
                principal: principal,
                totalRepay: totalRepay,
                repaid: 0,
                installments: installments,
                paidCount: 0,
                interval: interval,
                createdAt: uint64(block.timestamp),
                acceptedAt: 0,
                status: Status.Open,
                note: note
            })
        );
        _lent[msg.sender].push(id);
        if (borrower != address(0)) _borrowed[borrower].push(id);

        emit Created(id, msg.sender, borrower, token, principal, totalRepay, installments, interval);
    }

    /// @notice Withdraw an offer nobody accepted, or a request nobody funded.
    function cancel(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (a.status == Status.Requested) {
            if (msg.sender != a.borrower) revert OnlyBorrower();
            a.status = Status.Cancelled;
            emit Cancelled(id);
            return;
        }
        if (msg.sender != a.lender) revert OnlyLender();
        if (a.status != Status.Open) revert WrongStatus(a.status);
        a.status = Status.Cancelled;
        IERC20(a.token).safeTransfer(a.lender, a.principal);
        emit Cancelled(id);
    }

    function _checkTerms(
        address token,
        uint128 principal,
        uint128 totalRepay,
        uint32 installments,
        uint64 interval,
        string calldata note
    ) internal pure {
        if (
            token == address(0) || principal == 0 || totalRepay < installments || installments == 0
                || installments > MAX_INSTALLMENTS || interval < MIN_INTERVAL || bytes(note).length > 140
        ) revert InvalidTerms();
    }

    // ---------------------------------------------------------------- request / fund

    /// @notice Ask for money with a promise to pay it back. Posting the request is the borrower's
    ///         consent to the terms, so funding it starts the plan straight away.
    /// @param lender the only wallet allowed to fund it, or address(0) for anyone
    function request(
        address token,
        uint128 principal,
        uint128 totalRepay,
        uint32 installments,
        uint64 interval,
        address lender,
        string calldata note
    ) external nonReentrant returns (uint256 id) {
        _checkTerms(token, principal, totalRepay, installments, interval, note);
        if (lender == msg.sender) revert InvalidTerms();
        _checkAllowance(token, msg.sender, totalRepay);

        id = _agreements.length;
        _agreements.push(
            Agreement({
                lender: lender,
                borrower: msg.sender,
                claimSigner: address(0),
                token: token,
                principal: principal,
                totalRepay: totalRepay,
                repaid: 0,
                installments: installments,
                paidCount: 0,
                interval: interval,
                createdAt: uint64(block.timestamp),
                acceptedAt: 0,
                status: Status.Requested,
                note: note
            })
        );
        _borrowed[msg.sender].push(id);
        if (lender != address(0)) _lent[lender].push(id);

        emit Requested(id, msg.sender, lender, token, principal, totalRepay, installments, interval);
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
        _checkAllowance(a.token, a.borrower, a.totalRepay);

        a.status = Status.Active;
        a.acceptedAt = uint64(block.timestamp);
        IERC20(a.token).safeTransferFrom(msg.sender, a.borrower, a.principal);
        emit Funded(id, msg.sender, a.acceptedAt);
    }

    function _checkAllowance(address token, address borrower, uint256 required) internal view {
        uint256 allowance = IERC20(token).allowance(borrower, address(this));
        if (allowance < required) revert AllowanceTooLow(required, allowance);
    }

    // ---------------------------------------------------------------- accept

    /// @notice Digest the claim-link key signs to hand the agreement to `claimer`.
    function claimDigest(uint256 id, address claimer) public view returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode("usora.claim", block.chainid, address(this), id, claimer))
        );
    }

    /// @notice Accept the terms and receive the principal. The caller must already have
    ///         approved this contract for at least `totalRepay` of the token.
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

        _checkAllowance(a.token, msg.sender, a.totalRepay);

        a.status = Status.Active;
        a.acceptedAt = uint64(block.timestamp);
        IERC20(a.token).safeTransfer(msg.sender, a.principal);
        emit Accepted(id, msg.sender, a.acceptedAt);
    }

    // ---------------------------------------------------------------- repayments

    /// @notice Collect every installment that is due and payable. Never reverts for
    ///         "borrower can't pay", so keepers can batch safely.
    /// @return collected number of installments collected
    function collect(uint256 id) public nonReentrant returns (uint32 collected) {
        return _collect(id);
    }

    function collectMany(uint256[] calldata ids) external nonReentrant returns (uint32 total) {
        for (uint256 i; i < ids.length; ++i) {
            if (ids[i] < _agreements.length && _agreements[ids[i]].status == Status.Active) total += _collect(ids[i]);
        }
    }

    /// @notice Borrower pays the next installment now, ahead of schedule.
    function payNext(uint256 id) external nonReentrant {
        Agreement storage a = _get(id);
        if (msg.sender != a.borrower) revert OnlyBorrower();
        if (a.status != Status.Active) revert WrongStatus(a.status);
        _pay(id, a, msg.sender);
    }

    function _collect(uint256 id) internal returns (uint32 collected) {
        Agreement storage a = _get(id);
        if (a.status != Status.Active) revert WrongStatus(a.status);
        uint32 due = dueCount(id);
        IERC20 t = IERC20(a.token);
        while (a.paidCount < due) {
            uint256 amt = installmentAmount(id, a.paidCount);
            if (t.balanceOf(a.borrower) < amt || t.allowance(a.borrower, address(this)) < amt) {
                emit InstallmentMissed(id, a.paidCount + 1, amt);
                break;
            }
            _pay(id, a, a.borrower);
            collected++;
            if (a.status != Status.Active) break;
        }
    }

    function _pay(uint256 id, Agreement storage a, address payer) internal {
        uint256 amt = installmentAmount(id, a.paidCount);
        a.paidCount += 1;
        a.repaid += uint128(amt);
        IERC20(a.token).safeTransferFrom(payer, a.lender, amt);
        emit InstallmentPaid(id, a.paidCount, amt, payer);
        if (a.paidCount == a.installments) {
            a.status = Status.Repaid;
            emit Repaid(id);
        }
    }

    // ---------------------------------------------------------------- views

    /// @notice Amount of installment `index` (0-based). The last one absorbs rounding.
    function installmentAmount(uint256 id, uint32 index) public view returns (uint256) {
        Agreement storage a = _get(id);
        uint256 base = a.totalRepay / a.installments;
        return index == a.installments - 1 ? a.totalRepay - base * (a.installments - 1) : base;
    }

    /// @notice Due date of installment `index` (0-based); 0 before acceptance.
    function dueDate(uint256 id, uint32 index) public view returns (uint64) {
        Agreement storage a = _get(id);
        if (a.acceptedAt == 0) return 0;
        return a.acceptedAt + a.interval * (index + 1);
    }

    /// @notice How many installments are due by now (paid or not).
    function dueCount(uint256 id) public view returns (uint32) {
        Agreement storage a = _get(id);
        if (a.acceptedAt == 0) return 0;
        uint256 n = (block.timestamp - a.acceptedAt) / a.interval;
        return n > a.installments ? a.installments : uint32(n);
    }

    function isCollectable(uint256 id) public view returns (bool) {
        Agreement storage a = _get(id);
        return a.status == Status.Active && dueCount(id) > a.paidCount;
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

    /// @notice Ids in [from, to) whose installments can be collected now (for keepers).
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

    function _get(uint256 id) internal view returns (Agreement storage) {
        if (id >= _agreements.length) revert NotFound();
        return _agreements[id];
    }
}
