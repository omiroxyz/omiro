// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base} from "./Base.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";

contract SigningWallet {
    address immutable key;

    constructor(address key_) {
        key = key_;
    }

    function isValidSignature(bytes32 digest, bytes calldata sig) external view returns (bytes4) {
        return ecrecover(digest, uint8(sig[64]), bytes32(sig[:32]), bytes32(sig[32:64])) == key
            ? bytes4(0x1626ba7e)
            : bytes4(0);
    }
}

/// A signed limit names the operator that may use it and the payee it may pay. No owner call can point it anywhere else.
contract PairTest is Base {
    address other = makeAddr("other");
    OmiroCredits.SpendLimit l;
    bytes sig;

    function setUp() public override {
        super.setUp();
        depositUsdg(user, 20e6);
        l = limitFor(user, address(usdg), 20e6);
        sig = sign(userKey, l);
    }

    function _pair(address op, address to) internal {
        vm.startPrank(owner);
        credits.setOperator(op);
        credits.setPayee(to);
        vm.stopPrank();
    }

    function _refused(address op) internal {
        vm.prank(op);
        vm.expectRevert(OmiroCredits.WrongPair.selector);
        credits.charge(l, 4e6, sig);
    }

    /// After one honest charge the limit and its signature are public. They are of no use to the owner.
    function test_owner_cannot_replay_a_limit_signed_for_the_operator() public {
        charge(l, 10_000, sig);
        _pair(owner, owner);
        _refused(owner);
        // Writing the new pair into the old limit breaks the signature.
        l.operator = owner;
        l.payee = owner;
        vm.prank(owner);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 4e6, sig);
        assertEq(credits.accountOf(user, address(usdg)).balance, 20e6 - 10_000);
    }

    function test_deposit_before_during_and_after_a_change_is_out_of_reach() public {
        _pair(owner, owner);
        _refused(owner);
        depositUsdg(user, 5e6);
        _refused(owner);
        vm.warp(block.timestamp + 5 days);
        depositUsdg(user, 5e6);
        _refused(owner);
        assertEq(credits.accountOf(user, address(usdg)).balance, 30e6);
    }

    function test_operator_alone() public {
        vm.prank(owner);
        credits.setOperator(other);
        _refused(other);
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.NotOperator.selector);
        credits.charge(l, 1e6, sig);
    }

    function test_payee_alone() public {
        vm.prank(owner);
        credits.setPayee(other);
        _refused(operator);
    }

    function test_change_and_change_back() public {
        _pair(other, other);
        _refused(other);
        _pair(operator, other);
        _refused(operator);
        _pair(other, payee);
        _refused(other);
        _pair(operator, payee);
        charge(l, 1e6, sig);
        assertEq(credits.earned(address(usdg)), 1e6);
    }

    function test_new_signature_for_the_new_pair_works_and_only_there() public {
        _pair(other, other);
        OmiroCredits.SpendLimit memory n = limitFor(user, address(usdg), 2e6);
        bytes memory s = sign(userKey, n);
        vm.prank(other);
        credits.charge(n, 1e6, s);
        _pair(operator, payee);
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.WrongPair.selector);
        credits.charge(n, 2e6, s);
    }

    function test_contract_wallet() public {
        SigningWallet w = new SigningWallet(user);
        usdg.mint(address(w), 5e6);
        vm.startPrank(address(w));
        usdg.approve(address(credits), 5e6);
        credits.depositUsdg(5e6);
        vm.stopPrank();
        l = limitFor(address(w), address(usdg), 5e6);
        sig = sign(userKey, l);
        _pair(owner, owner);
        _refused(owner);
        l.operator = owner;
        l.payee = owner;
        vm.prank(owner);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 5e6, sig);
        (l.operator, l.payee) = (operator, payee);
        _pair(operator, payee);
        charge(l, 1e6, sig);
        assertEq(credits.accountOf(address(w), address(usdg)).balance, 4e6);
    }

    /// Money already charged is the project's. A new payee may receive it.
    function test_collect_pays_the_current_payee() public {
        charge(l, 1e6, sig);
        vm.prank(owner);
        credits.setPayee(other);
        credits.collect(address(usdg));
        assertEq(usdg.balanceOf(other), 1e6);
    }

    function test_operator_can_be_switched_off_at_once_and_people_still_leave() public {
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.NotOwner.selector);
        credits.removeOperator();
        vm.prank(owner);
        credits.removeOperator();
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.NotOperator.selector);
        credits.charge(l, 1e6, sig);
        vm.prank(user);
        credits.requestWithdrawal(address(usdg));
        vm.warp(block.timestamp + 1 hours);
        vm.prank(user);
        credits.withdraw(address(usdg), user);
        assertEq(usdg.balanceOf(user), 1_000e6);
    }
}
