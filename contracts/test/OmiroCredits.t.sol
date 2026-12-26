// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base} from "./Base.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// A contract wallet that accepts what its key signed, and tries to come back in when it is paid.
contract ContractWallet {
    address immutable KEY;
    OmiroCredits immutable CREDITS;
    bool public attack;
    bool public refuse;
    uint256 public innerFailures;

    constructor(address key, OmiroCredits c) {
        KEY = key;
        CREDITS = c;
    }

    function set(bool a, bool r) external {
        attack = a;
        refuse = r;
    }

    function isValidSignature(bytes32 digest, bytes calldata sig) external view returns (bytes4) {
        return ECDSA.recover(digest, sig) == KEY ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function deposit() external payable {
        CREDITS.depositEth{value: msg.value}();
    }

    function ask() external {
        CREDITS.requestWithdrawal(address(0));
    }

    function take(address to) external {
        CREDITS.withdraw(address(0), to);
    }

    receive() external payable {
        require(!refuse, "no thanks");
        if (attack) {
            (bool a,) = address(CREDITS).call(abi.encodeCall(CREDITS.withdraw, (address(0), address(this))));
            (bool b,) = address(CREDITS).call{value: 1}(abi.encodeCall(CREDITS.depositEth, ()));
            (bool c,) = address(CREDITS).call(abi.encodeCall(CREDITS.collect, (address(0))));
            if (!a) innerFailures++;
            if (!b) innerFailures++;
            if (!c) innerFailures++;
        }
    }
}

contract LoudWallet {
    function isValidSignature(bytes32, bytes calldata) external pure returns (uint256) {
        return 1;
    }
}

contract OmiroCreditsTest is Base {
    // ---------------------------------------------------------------------------------------------- deposits

    function test_deposit_eth_and_usdg() public {
        depositEth(user, 0.01 ether);
        depositUsdg(user, 10e6);
        assertEq(credits.accountOf(user, ETH).balance, 0.01 ether);
        assertEq(credits.accountOf(user, address(usdg)).balance, 10e6);
        assertEq(credits.totalCredit(ETH), 0.01 ether);
        assertEq(credits.totalCredit(address(usdg)), 10e6);
    }

    function test_wallet_caps_at_the_exact_edge() public {
        depositEth(user, 0.02 ether);
        vm.expectRevert(OmiroCredits.OverWalletCap.selector);
        depositEth(user, 1);
        depositUsdg(user, 30e6);
        vm.expectRevert(OmiroCredits.OverWalletCap.selector);
        depositUsdg(user, 1);
        address other = makeAddr("other");
        vm.deal(other, 1 ether);
        vm.expectRevert(OmiroCredits.OverWalletCap.selector);
        depositEth(other, 0.02 ether + 1);
    }

    function test_total_cap() public {
        for (uint256 i = 0; i < 100; i++) {
            address a = address(uint160(0x10000 + i));
            vm.deal(a, 1 ether);
            depositEth(a, 0.02 ether);
        }
        assertEq(credits.totalCredit(ETH), 2 ether);
        vm.expectRevert(OmiroCredits.OverTotalCap.selector);
        depositEth(user, 1);
    }

    function test_deposit_refusals() public {
        vm.expectRevert(OmiroCredits.ZeroAmount.selector);
        depositEth(user, 0);
        vm.expectRevert(OmiroCredits.ZeroAmount.selector);
        depositUsdg(user, 0);
        usdg.setSkim(1);
        vm.expectRevert(OmiroCredits.WrongAmountReceived.selector);
        depositUsdg(user, 5e6);
        vm.prank(user);
        (bool ok,) = address(credits).call{value: 1 ether}("");
        assertFalse(ok, "plain ETH transfers are refused");
    }

    function test_closed_deposits_do_not_touch_withdrawals_or_charges() public {
        depositEth(user, 0.01 ether);
        vm.prank(owner);
        credits.setDepositsOpen(false);
        vm.expectRevert(OmiroCredits.DepositsClosed.selector);
        depositEth(user, 1);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 1e6);
        charge(l, 1e6, sign(userKey, l));
        _withdrawAll(user, ETH);
    }

    // ---------------------------------------------------------------------------------------------- withdrawals

    function _withdrawAll(address who, address asset) internal returns (uint256 got) {
        vm.startPrank(who);
        credits.requestWithdrawal(asset);
        vm.warp(block.timestamp + 1 hours);
        uint256 before = asset == ETH ? who.balance : usdg.balanceOf(who);
        credits.withdraw(asset, who);
        got = (asset == ETH ? who.balance : usdg.balanceOf(who)) - before;
        vm.stopPrank();
    }

    function test_withdraw_waits_exactly_one_hour() public {
        depositEth(user, 0.01 ether);
        vm.startPrank(user);
        vm.expectRevert(OmiroCredits.NoWithdrawalRequested.selector);
        credits.withdraw(ETH, user);
        credits.requestWithdrawal(ETH);
        vm.expectRevert(OmiroCredits.WithdrawalPending.selector);
        credits.requestWithdrawal(ETH);
        uint256 t = block.timestamp;
        vm.warp(t + 1 hours - 1);
        vm.expectRevert(OmiroCredits.StillWaiting.selector);
        credits.withdraw(ETH, user);
        vm.warp(t + 1 hours);
        uint256 before = user.balance;
        credits.withdraw(ETH, user);
        assertEq(user.balance - before, 0.01 ether);
        vm.stopPrank();
        assertEq(address(credits).balance, 0);
        assertEq(credits.accountOf(user, ETH).epoch, 1);
    }

    function test_withdraw_works_when_the_price_feed_is_dead_and_everyone_is_gone() public {
        depositEth(user, 0.02 ether);
        depositUsdg(user, 30e6);
        feed.set(0, 0);
        vm.startPrank(owner);
        credits.setDepositsOpen(false);
        credits.setOperator(address(1));
        credits.setPayee(address(1));
        vm.stopPrank();
        assertEq(_withdrawAll(user, ETH), 0.02 ether);
        assertEq(_withdrawAll(user, address(usdg)), 30e6);
    }

    function test_no_deposit_while_waiting_and_cancel() public {
        depositEth(user, 0.01 ether);
        vm.prank(user);
        credits.requestWithdrawal(ETH);
        vm.expectRevert(OmiroCredits.WithdrawalPending.selector);
        depositEth(user, 1);
        vm.prank(user);
        credits.cancelWithdrawal(ETH);
        depositEth(user, 1);
        vm.prank(user);
        vm.expectRevert(OmiroCredits.NoWithdrawalRequested.selector);
        credits.cancelWithdrawal(ETH);
    }

    function test_nobody_can_withdraw_for_someone_else() public {
        depositEth(user, 0.01 ether);
        vm.prank(user);
        credits.requestWithdrawal(ETH);
        vm.warp(block.timestamp + 2 hours);
        address[3] memory others = [owner, operator, payee];
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(others[i]);
            vm.expectRevert(OmiroCredits.NoWithdrawalRequested.selector);
            credits.withdraw(ETH, others[i]);
        }
    }

    function test_withdraw_to_zero_and_unknown_asset() public {
        vm.startPrank(user);
        vm.expectRevert(OmiroCredits.ZeroAddress.selector);
        credits.withdraw(ETH, address(0));
        vm.expectRevert(OmiroCredits.UnknownAsset.selector);
        credits.requestWithdrawal(address(0xBEEF));
        vm.expectRevert(OmiroCredits.UnknownAsset.selector);
        credits.withdraw(address(0xBEEF), user);
        vm.expectRevert(OmiroCredits.UnknownAsset.selector);
        credits.collect(address(0xBEEF));
        vm.stopPrank();
    }

    function test_withdrawal_ends_old_limits_also_with_an_empty_account() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 5e6);
        bytes memory sig = sign(userKey, l);
        charge(l, 1e6, sig);
        _withdrawAll(user, ETH);
        depositEth(user, 0.01 ether);
        vm.expectRevert(OmiroCredits.WrongEpoch.selector);
        charge(l, 2e6, sig);
        // a second round with nothing in the account
        address fresh = makeAddr("fresh");
        assertEq(_withdrawAll(fresh, ETH), 0);
        assertEq(credits.accountOf(fresh, ETH).epoch, 1);
    }

    // ---------------------------------------------------------------------------------------------- charging

    function test_charge_eth_at_the_feed_price() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        bytes memory sig = sign(userKey, l);
        charge(l, 800_000, sig); // $0.80 at $1,600 = 0.0005 ETH
        assertEq(credits.earned(ETH), 0.0005 ether);
        assertEq(credits.accountOf(user, ETH).balance, 0.0095 ether);
        charge(l, 2e6, sig); // total $2, so $1.20 more
        assertEq(credits.earned(ETH), 0.00125 ether);
        vm.expectRevert(OmiroCredits.NothingNew.selector);
        charge(l, 2e6, sig);
        vm.expectRevert(OmiroCredits.OverSignedLimit.selector);
        charge(l, 2e6 + 1, sig);
    }

    function test_charge_usdg_one_to_one_without_the_feed() public {
        depositUsdg(user, 10e6);
        feed.set(-1, 0);
        OmiroCredits.SpendLimit memory l = limitFor(user, address(usdg), 3e6);
        charge(l, 123_456, sign(userKey, l));
        assertEq(credits.earned(address(usdg)), 123_456);
    }

    function test_charge_can_only_empty_the_account() public {
        depositEth(user, 0.001 ether); // $1.60
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 50e6);
        charge(l, 50e6, sign(userKey, l));
        assertEq(credits.earned(ETH), 0.001 ether);
        assertEq(credits.accountOf(user, ETH).balance, 0);
    }

    function test_charge_during_the_wait_but_not_after_the_payout() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        bytes memory sig = sign(userKey, l);
        vm.prank(user);
        credits.requestWithdrawal(ETH);
        charge(l, 1e6, sig);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(user);
        credits.withdraw(ETH, user);
        vm.expectRevert(OmiroCredits.WrongEpoch.selector);
        charge(l, 2e6, sig);
    }

    function test_only_the_operator_and_only_with_the_right_signature() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        bytes memory sig = sign(userKey, l);
        vm.prank(owner);
        vm.expectRevert(OmiroCredits.NotOperator.selector);
        credits.charge(l, 1, sig);
        (, uint256 wrong) = makeAddrAndKey("wrong");
        bytes memory other = sign(wrong, l);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 1, other);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 1, "");
        // every changed field breaks the signature
        OmiroCredits.SpendLimit memory m = limitFor(user, ETH, 2e6 + 1);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(m, 1, sig);
        m = limitFor(user, address(usdg), 2e6);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(m, 1, sig);
        m = limitFor(user, ETH, 2e6);
        m.validUntil += 1;
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(m, 1, sig);
    }

    function test_signature_from_another_contract_or_chain_is_refused() public {
        depositEth(user, 0.01 ether);
        OmiroCredits twin = new OmiroCredits(address(usdg), address(feed), owner, operator, payee);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(userKey, twin.limitDigest(l));
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 1, abi.encodePacked(r, s, v));
        bytes memory sig = sign(userKey, l);
        vm.chainId(1);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 1, sig);
    }

    function test_limit_times() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        bytes memory sig = sign(userKey, l);
        vm.warp(l.validUntil);
        feed.set(1_600e8, block.timestamp);
        charge(l, 1, sig);
        vm.warp(uint256(l.validUntil) + 1);
        vm.expectRevert(OmiroCredits.LimitExpired.selector);
        charge(l, 2, sig);
        l.validUntil = uint64(block.timestamp + 30 days + 1);
        sig = sign(userKey, l);
        vm.expectRevert(OmiroCredits.LimitTooLong.selector);
        charge(l, 2, sig);
    }

    function test_stale_or_absurd_price_stops_eth_charges() public {
        depositEth(user, 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        bytes memory sig = sign(userKey, l);
        uint256 t = block.timestamp;
        feed.set(1_600e8, t - 25 hours - 1);
        vm.expectRevert(OmiroCredits.BadPrice.selector);
        charge(l, 1e6, sig);
        feed.set(1_600e8, t + 1);
        vm.expectRevert(OmiroCredits.BadPrice.selector);
        charge(l, 1e6, sig);
        int256[4] memory bad = [int256(100e8 - 1), 100_000e8 + 1, 0, -5];
        for (uint256 i = 0; i < 4; i++) {
            feed.set(bad[i], t);
            vm.expectRevert(OmiroCredits.BadPrice.selector);
            charge(l, 1e6, sig);
        }
        feed.set(100e8, t - 25 hours);
        charge(l, 1e6, sig);
    }

    // ---------------------------------------------------------------------------------------------- contract wallets

    function test_contract_wallet_signs_and_cannot_come_back_in() public {
        ContractWallet w = new ContractWallet(user, credits);
        w.deposit{value: 0.01 ether}();
        depositEth(user, 0.01 ether); // someone else's money is in the contract too
        OmiroCredits.SpendLimit memory l = limitFor(address(w), ETH, 2e6);
        charge(l, 1e6, sign(userKey, l));
        (, uint256 wrong) = makeAddrAndKey("wrong");
        bytes memory other = sign(wrong, l);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 2e6, other);
        w.set(true, false);
        w.ask();
        vm.warp(block.timestamp + 1 hours);
        w.take(address(w));
        assertEq(w.innerFailures(), 3, "every way back in was refused");
        assertEq(address(credits).balance, credits.totalCredit(ETH) + credits.earned(ETH));
        assertEq(credits.accountOf(user, ETH).balance, 0.01 ether);
    }

    function test_wallet_that_refuses_eth_can_name_another_address() public {
        ContractWallet w = new ContractWallet(user, credits);
        w.deposit{value: 0.01 ether}();
        w.set(false, true);
        w.ask();
        vm.warp(block.timestamp + 1 hours);
        vm.expectRevert(OmiroCredits.PaymentFailed.selector);
        w.take(address(w));
        address other = makeAddr("elsewhere");
        w.take(other);
        assertEq(other.balance, 0.01 ether);
    }

    function test_strange_answers_from_a_contract_are_not_a_signature() public {
        LoudWallet w = new LoudWallet();
        vm.deal(address(w), 1 ether);
        depositEth(address(w), 0.01 ether);
        OmiroCredits.SpendLimit memory l = limitFor(address(w), ETH, 2e6);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        charge(l, 1, "");
    }

    function test_wallet_with_delegated_code_can_still_sign_with_its_key() public {
        depositEth(user, 0.01 ether);
        vm.etch(user, hex"ef0100000000000000000000000000000000000000beef");
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 2e6);
        charge(l, 1e6, sign(userKey, l));
    }

    // ---------------------------------------------------------------------------------------------- roles

    function test_collect_goes_only_to_the_payee() public {
        depositEth(user, 0.01 ether);
        depositUsdg(user, 10e6);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 1.6e6);
        charge(l, 1.6e6, sign(userKey, l));
        l = limitFor(user, address(usdg), 2e6);
        charge(l, 2e6, sign(userKey, l));
        vm.startPrank(makeAddr("anyone"));
        credits.collect(ETH);
        credits.collect(address(usdg));
        vm.expectRevert(OmiroCredits.ZeroAmount.selector);
        credits.collect(ETH);
        vm.stopPrank();
        assertEq(payee.balance, 0.001 ether);
        assertEq(usdg.balanceOf(payee), 2e6);
        assertEq(address(credits).balance, credits.totalCredit(ETH));
    }

    function test_owner_functions_are_owner_only() public {
        vm.startPrank(operator);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.setOperator(operator);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.setPayee(operator);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.setDepositsOpen(false);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.offerOwnership(operator);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.takeOwnership();
        vm.stopPrank();
        vm.startPrank(owner);
        vm.expectRevert(OmiroCredits.ZeroAddress.selector);
        credits.setOperator(address(0));
        vm.expectRevert(OmiroCredits.ZeroAddress.selector);
        credits.setPayee(address(0));
        credits.offerOwnership(payee);
        vm.stopPrank();
        assertEq(credits.owner(), owner, "nothing changes until the new owner accepts");
        vm.prank(payee);
        credits.takeOwnership();
        assertEq(credits.owner(), payee);
        vm.prank(owner);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.setDepositsOpen(false);
    }

    function test_constructor_refuses_zero_addresses() public {
        address[5] memory a = [address(usdg), address(feed), owner, operator, payee];
        for (uint256 i = 0; i < 5; i++) {
            address[5] memory b = a;
            b[i] = address(0);
            vm.expectRevert(OmiroCredits.ZeroAddress.selector);
            new OmiroCredits(b[0], b[1], b[2], b[3], b[4]);
        }
    }

    // ---------------------------------------------------------------------------------------------- fuzz

    function testFuzz_charge_never_takes_more_than_signed_or_held(uint96 dep, uint64 max, uint64 spent, uint64 price)
        public
    {
        dep = uint96(bound(dep, 1, 0.02 ether));
        max = uint64(bound(max, 1, 1_000e6));
        spent = uint64(bound(spent, 1, max));
        int256 p = int256(bound(uint256(price), 100e8, 100_000e8));
        feed.set(p, block.timestamp);
        depositEth(user, dep);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, max);
        charge(l, spent, sign(userKey, l));
        uint256 took = credits.earned(ETH);
        assertLe(took, dep);
        // taken wei × price is never worth more than the signed dollars
        assertLe(took * uint256(p), uint256(spent) * 1e20);
        assertEq(uint256(credits.accountOf(user, ETH).balance) + took, dep);
        assertEq(_withdrawAll(user, ETH), dep - took);
    }

    function testFuzz_many_small_charges_never_cost_more_than_one(uint8 n, uint64 step) public {
        n = uint8(bound(n, 1, 40));
        step = uint64(bound(step, 1, 20_000));
        depositEth(user, 0.02 ether);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 30e6);
        bytes memory sig = sign(userKey, l);
        for (uint64 i = 1; i <= n; i++) {
            charge(l, step * i, sig);
        }
        assertLe(credits.earned(ETH), (uint256(step) * n * 1e20) / 1_600e8);
    }
}
