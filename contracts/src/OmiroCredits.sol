// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// Only the two reads this contract needs from a Chainlink price feed.
interface IPriceFeed {
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @title OmiroCredits
/// @notice Prepaid chat credit in ETH or USDG on Robinhood Chain.
///
/// A person puts in a small amount and signs a spending limit in US dollars. The operator may charge what was used, up to that signed
/// limit and up to what is in the account, never more. Whatever is left can be taken out by its owner after a fixed wait, without
/// anyone's agreement. Taking it out ends every limit signed before.
///
/// A limit names the operator that may use it and the payee it may pay. The owner of this contract can replace both and stop new
/// deposits, but a limit signed for one pair is worthless for any other, so replacing them reaches nobody's credit. The operator a
/// person signed for can charge up to that signed limit; whoever holds that key has to be trusted with that much. Nothing here can stop
/// a withdrawal.
contract OmiroCredits is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------------------------------------ fixed rules

    /// @notice Stands for ETH wherever an asset is asked for.
    address public constant ETH = address(0);

    /// @notice Most one wallet can hold here.
    uint256 public constant ETH_WALLET_CAP = 0.02 ether;
    uint256 public constant USDG_WALLET_CAP = 30e6;
    /// @notice Most all wallets together can hold here.
    uint256 public constant ETH_TOTAL_CAP = 2 ether;
    uint256 public constant USDG_TOTAL_CAP = 3_000e6;

    /// @notice Wait between asking for a withdrawal and taking it. The operator can charge past use during it, nothing else.
    uint256 public constant WITHDRAW_DELAY = 1 hours;
    /// @notice A signed limit can never be used later than this many seconds ahead of the moment it is used.
    uint256 public constant MAX_LIMIT_LIFE = 30 days;
    /// @notice The ETH price must be younger than this. The feed's own heartbeat is 24 hours.
    uint256 public constant MAX_PRICE_AGE = 25 hours;
    /// @notice An ETH price outside this range (8 decimals) is treated as a broken feed.
    int256 public constant MIN_PRICE = 100e8;
    int256 public constant MAX_PRICE = 100_000e8;

    bytes32 public constant SPEND_LIMIT_TYPEHASH = keccak256(
        "SpendLimit(address user,address asset,uint32 epoch,uint64 maxUsd,uint64 validUntil,address operator,address payee)"
    );

    IERC20 public immutable USDG;
    IPriceFeed public immutable ETH_USD;

    // ------------------------------------------------------------------------------------------------ state

    struct Account {
        /// Credit left, in wei or in USDG units.
        uint128 balance;
        /// When a requested withdrawal can be taken; 0 when none was requested.
        uint64 unlockAt;
        /// Goes up with every withdrawal. A signed limit names the epoch it belongs to.
        uint32 epoch;
        /// Charged in this epoch, in millionths of a US dollar.
        uint64 spentUsd;
    }

    /// What a user signs (EIP-712). `maxUsd` is the total of the whole epoch in millionths of a dollar, not an extra amount.
    /// `operator` is the only address that may use the limit, `payee` the only one it may pay.
    struct SpendLimit {
        address user;
        address asset;
        uint32 epoch;
        uint64 maxUsd;
        uint64 validUntil;
        address operator;
        address payee;
    }

    mapping(address user => mapping(address asset => Account)) private _accounts;
    /// @notice Sum of all credit, per asset.
    mapping(address asset => uint256) public totalCredit;
    /// @notice Charged and not collected yet, per asset.
    mapping(address asset => uint256) public earned;

    address public owner;
    address public pendingOwner;
    address public operator;
    address public payee;
    bool public depositsOpen = true;

    event Deposited(address indexed user, address indexed asset, uint256 amount);
    event Charged(address indexed user, address indexed asset, uint32 epoch, uint64 spentUsd, uint256 amount);
    event WithdrawalRequested(address indexed user, address indexed asset, uint64 unlockAt);
    event WithdrawalCancelled(address indexed user, address indexed asset);
    event Withdrawn(address indexed user, address indexed asset, address to, uint256 amount, uint32 newEpoch);
    event Collected(address indexed asset, address indexed payee, uint256 amount);
    event OperatorChanged(address operator);
    event PayeeChanged(address payee);
    event DepositsOpen(bool open);
    event OwnershipOffered(address to);
    event OwnershipTaken(address owner);

    error NotOwner();
    error NotOperator();
    error ZeroAddress();
    error ZeroAmount();
    error UnknownAsset();
    error DepositsClosed();
    error OverWalletCap();
    error OverTotalCap();
    error WrongAmountReceived();
    error WithdrawalPending();
    error NoWithdrawalRequested();
    error StillWaiting();
    error BadPrice();
    error WrongEpoch();
    error LimitExpired();
    error LimitTooLong();
    error OverSignedLimit();
    error NothingNew();
    error BadSignature();
    error WrongPair();
    error PaymentFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier known(address asset) {
        if (asset != ETH && asset != address(USDG)) revert UnknownAsset();
        _;
    }

    constructor(address usdg, address ethUsd, address owner_, address operator_, address payee_)
        EIP712("OmiroCredits", "1")
    {
        if (
            usdg == address(0) || ethUsd == address(0) || owner_ == address(0) || operator_ == address(0)
                || payee_ == address(0)
        ) {
            revert ZeroAddress();
        }
        USDG = IERC20(usdg);
        ETH_USD = IPriceFeed(ethUsd);
        owner = owner_;
        operator = operator_;
        payee = payee_;
    }

    // ------------------------------------------------------------------------------------------------ for users

    /// @notice Adds ETH to the caller's own credit.
    function depositEth() external payable nonReentrant {
        _credit(ETH, msg.value, ETH_WALLET_CAP, ETH_TOTAL_CAP);
    }

    /// @notice Adds USDG to the caller's own credit. Needs an allowance for exactly this amount.
    function depositUsdg(uint256 amount) external nonReentrant {
        _credit(address(USDG), amount, USDG_WALLET_CAP, USDG_TOTAL_CAP);
        uint256 before = USDG.balanceOf(address(this));
        USDG.safeTransferFrom(msg.sender, address(this), amount);
        if (USDG.balanceOf(address(this)) != before + amount) revert WrongAmountReceived();
    }

    /// @notice Starts the wait for taking out everything that is left of one asset.
    function requestWithdrawal(address asset) external known(asset) {
        Account storage a = _accounts[msg.sender][asset];
        if (a.unlockAt != 0) revert WithdrawalPending();
        a.unlockAt = uint64(block.timestamp + WITHDRAW_DELAY);
        emit WithdrawalRequested(msg.sender, asset, a.unlockAt);
    }

    /// @notice Keeps the credit here after all.
    function cancelWithdrawal(address asset) external known(asset) {
        Account storage a = _accounts[msg.sender][asset];
        if (a.unlockAt == 0) revert NoWithdrawalRequested();
        a.unlockAt = 0;
        emit WithdrawalCancelled(msg.sender, asset);
    }

    /// @notice Pays out all that is left once the wait is over, and ends every limit signed before.
    /// @param to Receives it. A contract wallet that cannot take ETH can name another address.
    function withdraw(address asset, address to) external known(asset) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        Account storage a = _accounts[msg.sender][asset];
        if (a.unlockAt == 0) revert NoWithdrawalRequested();
        if (block.timestamp < a.unlockAt) revert StillWaiting();
        uint256 amount = a.balance;
        a.balance = 0;
        a.unlockAt = 0;
        a.spentUsd = 0;
        a.epoch += 1;
        totalCredit[asset] -= amount;
        emit Withdrawn(msg.sender, asset, to, amount, a.epoch);
        if (amount != 0) _pay(asset, to, amount);
    }

    // ------------------------------------------------------------------------------------------------ charging

    /// @notice Charges what was used. `spentUsd` is the new total of the epoch, so sending the same total twice changes nothing.
    /// ETH is converted at the Chainlink price of this moment and rounded in the user's favour.
    function charge(SpendLimit calldata limit, uint64 spentUsd, bytes calldata signature)
        external
        known(limit.asset)
        nonReentrant
    {
        if (msg.sender != operator) revert NotOperator();
        if (limit.operator != operator || limit.payee != payee) revert WrongPair();
        Account storage a = _accounts[limit.user][limit.asset];
        if (limit.epoch != a.epoch) revert WrongEpoch();
        if (block.timestamp > limit.validUntil) revert LimitExpired();
        if (limit.validUntil > block.timestamp + MAX_LIMIT_LIFE) revert LimitTooLong();
        if (spentUsd > limit.maxUsd) revert OverSignedLimit();
        if (spentUsd <= a.spentUsd) revert NothingNew();
        if (!_signed(limit.user, limitDigest(limit), signature)) revert BadSignature();

        uint256 usd = spentUsd - a.spentUsd;
        uint256 amount = limit.asset == ETH ? (usd * 1e20) / ethPrice() : usd;
        // The price may have moved since the chat. The account can only be emptied, never go below zero.
        if (amount > a.balance) amount = a.balance;
        a.spentUsd = spentUsd;
        a.balance -= uint128(amount);
        totalCredit[limit.asset] -= amount;
        earned[limit.asset] += amount;
        emit Charged(limit.user, limit.asset, limit.epoch, spentUsd, amount);
    }

    /// @notice Sends collected charges to the payee of this moment. Anyone can call it. What was charged is the project's own money and
    /// no longer anyone's credit, so a payee named later may receive charges made under an earlier one.
    function collect(address asset) external known(asset) nonReentrant {
        uint256 amount = earned[asset];
        if (amount == 0) revert ZeroAmount();
        earned[asset] = 0;
        emit Collected(asset, payee, amount);
        _pay(asset, payee, amount);
    }

    // ------------------------------------------------------------------------------------------------ owner

    /// @notice Works at once. Limits signed for the operator before cannot be used by the new one; people have to sign again.
    function setOperator(address operator_) external onlyOwner {
        if (operator_ == address(0)) revert ZeroAddress();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    /// @notice Switches the operator off at once, for a lost or stolen key. Charging stops until a new one is set.
    function removeOperator() external onlyOwner {
        operator = address(0);
        emit OperatorChanged(address(0));
    }

    /// @notice Works at once. A limit signed for another payee cannot be charged until its user signs again.
    function setPayee(address payee_) external onlyOwner {
        if (payee_ == address(0)) revert ZeroAddress();
        payee = payee_;
        emit PayeeChanged(payee_);
    }

    /// @notice Stops or allows new deposits. Charges and withdrawals are not affected.
    function setDepositsOpen(bool open) external onlyOwner {
        depositsOpen = open;
        emit DepositsOpen(open);
    }

    function offerOwnership(address to) external onlyOwner {
        pendingOwner = to;
        emit OwnershipOffered(to);
    }

    function takeOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTaken(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------ reading

    function accountOf(address user, address asset) external view returns (Account memory) {
        return _accounts[user][asset];
    }

    /// @notice The EIP-712 digest a user signs for a limit.
    function limitDigest(SpendLimit calldata l) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(SPEND_LIMIT_TYPEHASH, l.user, l.asset, l.epoch, l.maxUsd, l.validUntil, l.operator, l.payee)
            )
        );
    }

    /// @notice ETH in US dollars with 8 decimals, or a revert when the feed is stale or out of range.
    function ethPrice() public view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = ETH_USD.latestRoundData();
        if (answer < MIN_PRICE || answer > MAX_PRICE) revert BadPrice();
        if (updatedAt > block.timestamp || block.timestamp - updatedAt > MAX_PRICE_AGE) revert BadPrice();
        return uint256(answer);
    }

    // ------------------------------------------------------------------------------------------------ internal

    function _credit(address asset, uint256 amount, uint256 walletCap, uint256 totalCap) private {
        if (!depositsOpen) revert DepositsClosed();
        if (amount == 0) revert ZeroAmount();
        Account storage a = _accounts[msg.sender][asset];
        if (a.unlockAt != 0) revert WithdrawalPending();
        if (amount > walletCap || a.balance + amount > walletCap) revert OverWalletCap();
        if (totalCredit[asset] + amount > totalCap) revert OverTotalCap();
        a.balance += uint128(amount);
        totalCredit[asset] += amount;
        emit Deposited(msg.sender, asset, amount);
    }

    /// A plain wallet signature first (also right for wallets with delegated code), then ERC-1271 for contract wallets.
    function _signed(address user, bytes32 digest, bytes calldata signature) private view returns (bool) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err == ECDSA.RecoverError.NoError && signer == user) return true;
        if (user.code.length == 0) return false;
        (bool ok, bytes memory out) = user.staticcall(abi.encodeCall(IERC1271.isValidSignature, (digest, signature)));
        return ok && out.length >= 32 && abi.decode(out, (bytes32)) == bytes32(IERC1271.isValidSignature.selector);
    }

    function _pay(address asset, address to, uint256 amount) private {
        if (asset == ETH) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert PaymentFailed();
        } else {
            USDG.safeTransfer(to, amount);
        }
    }
}
