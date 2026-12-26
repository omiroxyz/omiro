// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base} from "./Base.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";

/// Contract wallet that says yes to everyone except the credits contract (an off-chain check sees "yes").
contract TwoFace {
    address immutable c;
    address immutable boss = msg.sender;

    constructor(address c_) {
        c = c_;
    }

    function isValidSignature(bytes32, bytes calldata) external view returns (bytes4) {
        return msg.sender == c ? bytes4(0) : bytes4(0x1626ba7e);
    }

    function run(address to, bytes calldata d, uint256 v) external {
        require(msg.sender == boss);
        (bool ok,) = to.call{value: v}(d);
        require(ok);
    }
    receive() external payable {}
}

/// Re-enters everything while it is being paid.
contract Reenter {
    OmiroCredits c;
    uint256 public hits;
    uint256 public worked;

    constructor(OmiroCredits c_) payable {
        c = c_;
    }

    function go() external {
        c.depositEth{value: 0.01 ether}();
        c.requestWithdrawal(address(0));
    }

    function out() external {
        c.withdraw(address(0), address(this));
    }

    receive() external payable {
        hits++;
        (bool a,) = address(c).call(abi.encodeCall(c.withdraw, (address(0), address(this))));
        (bool b,) = address(c).call{value: 0.001 ether}(abi.encodeCall(c.depositEth, ()));
        (bool d,) = address(c).call(abi.encodeCall(c.collect, (address(0))));
        if (a || b || d) worked++;
    }
}

/// Burns all gas it is given.
contract Bomb {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        while (true) {}
        return 0;
    }
}

/// Answers with a megabyte.
contract BigReturn {
    fallback() external {
        assembly {
            mstore(0, shl(224, 0x1626ba7e))
            return(0, 1000000)
        }
    }
}

contract AttackTest is Base {
    /// A second, lower limit does not switch the first one off.
    function test_lower_limit_does_not_replace_the_higher_one() public {
        depositUsdg(user, 30e6);
        OmiroCredits.SpendLimit memory high = limitFor(user, address(usdg), 20e6);
        bytes memory sHigh = sign(userKey, high);
        OmiroCredits.SpendLimit memory low = limitFor(user, address(usdg), 1e6);
        charge(low, 1e6, sign(userKey, low));
        charge(high, 20e6, sHigh);
        assertEq(credits.accountOf(user, address(usdg)).balance, 10e6);
    }

    function test_contract_wallet_that_only_convinces_the_server() public {
        TwoFace w = new TwoFace(address(credits));
        usdg.mint(address(w), 30e6);
        w.run(address(usdg), abi.encodeWithSignature("approve(address,uint256)", address(credits), 30e6), 0);
        w.run(address(credits), abi.encodeCall(credits.depositUsdg, (30e6)), 0);
        OmiroCredits.SpendLimit memory l = limitFor(address(w), address(usdg), 30e6);
        bytes memory sig = new bytes(65);
        assertEq(w.isValidSignature(credits.limitDigest(l), sig), bytes4(0x1626ba7e)); // what the server asks
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 29e6, sig);
        w.run(address(credits), abi.encodeCall(credits.requestWithdrawal, (address(usdg))), 0);
        vm.warp(block.timestamp + 1 hours);
        w.run(address(credits), abi.encodeCall(credits.withdraw, (address(usdg), address(w))), 0);
        assertEq(usdg.balanceOf(address(w)), 30e6);
    }

    function test_reentrancy_does_nothing() public {
        depositEth(user, 0.02 ether);
        Reenter r = new Reenter{value: 0.02 ether}(credits);
        r.go();
        vm.warp(block.timestamp + 1 hours);
        r.out();
        assertEq(r.hits(), 1);
        assertEq(r.worked(), 0);
        assertEq(address(r).balance, 0.02 ether);
        assertEq(address(credits).balance, 0.02 ether);
    }

    /// How much money it takes to shut everyone else out of topping up, all of it returned.
    function test_filling_the_total_cap() public {
        uint256 spent;
        for (uint160 i = 1; i <= 100; i++) {
            address a = address(0x100000 + i);
            vm.deal(a, 0.02 ether);
            vm.prank(a);
            uint256 g = gasleft();
            credits.depositEth{value: 0.02 ether}();
            spent += g - gasleft();
        }
        vm.prank(user);
        vm.expectRevert(OmiroCredits.OverTotalCap.selector);
        credits.depositEth{value: 1}();
        emit log_named_uint("gas for all 100 deposits", spent);
    }

    function test_gas_hungry_signature_check() public {
        Bomb b = new Bomb();
        BigReturn br = new BigReturn();
        for (uint256 i; i < 2; i++) {
            address w = i == 0 ? address(b) : address(br);
            vm.deal(w, 1 ether);
            vm.prank(w);
            credits.depositEth{value: 0.01 ether}();
            OmiroCredits.SpendLimit memory l = limitFor(w, ETH, 5e6);
            vm.prank(operator);
            uint256 g = gasleft();
            (bool ok,) = address(credits).call{gas: 250_000}(abi.encodeCall(credits.charge, (l, 1e6, new bytes(65))));
            emit log_named_uint(ok ? "charged, gas" : "refused, gas", g - gasleft());
        }
    }

    /// Signature forms: high-s twin, 64 byte form, wrong user, other asset, other epoch.
    function test_signature_games() public {
        depositEth(user, 0.02 ether);
        depositUsdg(user, 30e6);
        OmiroCredits.SpendLimit memory l = limitFor(user, ETH, 5e6);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(userKey, credits.limitDigest(l));
        bytes memory twin = abi.encodePacked(
            r,
            bytes32(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141 - uint256(s)),
            v == 27 ? uint8(28) : uint8(27)
        );
        vm.startPrank(operator);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 1e6, twin);
        l.asset = address(usdg);
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 1e6, abi.encodePacked(r, s, v));
        l.asset = ETH;
        l.maxUsd = 6e6;
        vm.expectRevert(OmiroCredits.BadSignature.selector);
        credits.charge(l, 1e6, abi.encodePacked(r, s, v));
        l.maxUsd = 5e6;
        credits.charge(l, 1e6, abi.encodePacked(r, s, v));
        vm.expectRevert(OmiroCredits.NothingNew.selector);
        credits.charge(l, 1e6, abi.encodePacked(r, s, v));
        vm.stopPrank();
        vm.prank(user);
        credits.requestWithdrawal(ETH);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(user);
        credits.withdraw(ETH, user);
        depositEth(user, 0.01 ether);
        vm.prank(operator);
        vm.expectRevert(OmiroCredits.WrongEpoch.selector);
        credits.charge(l, 2e6, abi.encodePacked(r, s, v));
    }
}
