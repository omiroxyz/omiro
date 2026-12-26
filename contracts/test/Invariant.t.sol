// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base, TestFeed, TestUsdg} from "./Base.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";
import {Test} from "forge-std/Test.sol";

/// Random deposits, charges, withdrawals, price moves and owner actions by five wallets.
contract Handler is Test {
    OmiroCredits public credits;
    TestUsdg usdg;
    TestFeed feed;
    address owner;
    address[5] public users;
    uint256[5] keys;
    mapping(address => mapping(address => uint256)) public putIn;
    mapping(address => mapping(address => uint256)) public takenOut;
    mapping(address => mapping(address => uint256)) public chargedTo;
    mapping(bytes32 => uint64) public signedMax;
    address first;
    address firstPayee;
    /// Every limit that was ever signed, with its signature.
    OmiroCredits.SpendLimit[] limits;
    bytes[] signatures;
    uint256 public replays;
    uint256 public exactReplays;
    bool public broken;
    uint256 public charges;
    uint256 public withdrawals;

    constructor(OmiroCredits c, TestUsdg u, TestFeed f, address o, address op) {
        (credits, usdg, feed, owner) = (c, u, f, o);
        (first, firstPayee) = (op, c.payee());
        for (uint256 i = 0; i < 5; i++) {
            (users[i], keys[i]) = makeAddrAndKey(string(abi.encodePacked("h", i)));
            vm.deal(users[i], 100 ether);
            usdg.mint(users[i], 1e12);
            vm.prank(users[i]);
            usdg.approve(address(c), type(uint256).max);
        }
    }

    /// A failed assert inside a handler only counts as a reverted call, so a broken rule is remembered and checked by the invariants.
    function _must(bool ok) private {
        if (!ok) broken = true;
    }

    function asset(bool eth) public view returns (address) {
        return eth ? address(0) : address(usdg);
    }

    function deposit(uint8 who, bool eth, uint96 amount) external {
        address u = users[who % 5];
        amount = uint96(bound(amount, 1, eth ? 0.02 ether : 30e6));
        vm.prank(u);
        if (eth) credits.depositEth{value: amount}();
        else credits.depositUsdg(amount);
        putIn[u][asset(eth)] += amount;
    }

    /// A person signs a limit for the pair that is in place now. It is public from then on, used or not.
    function signLimit(uint8 who, bool eth, uint64 max)
        public
        returns (OmiroCredits.SpendLimit memory l, bytes memory sig)
    {
        address u = users[who % 5];
        l = OmiroCredits.SpendLimit(
            u,
            asset(eth),
            credits.accountOf(u, asset(eth)).epoch,
            uint64(bound(max, 1, 40e6)),
            uint64(block.timestamp + 1 days),
            credits.operator(),
            credits.payee()
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[who % 5], credits.limitDigest(l));
        sig = abi.encodePacked(r, s, v);
        limits.push(l);
        signatures.push(sig);
    }

    function charge(uint8 who, bool eth, uint64 max, uint64 spent) external {
        address u = users[who % 5];
        address a = asset(eth);
        spent = uint64(bound(spent, 1, 45e6)); // sometimes over the limit on purpose
        (OmiroCredits.SpendLimit memory l, bytes memory sig) = signLimit(who, eth, max);
        uint256 before = credits.earned(a);
        address op = credits.operator();
        vm.prank(op == address(0) ? address(0xdead) : op);
        credits.charge(l, spent, sig);
        _must(spent <= l.maxUsd);
        chargedTo[u][a] += credits.earned(a) - before;
        charges++;
    }

    function ask(uint8 who, bool eth) external {
        vm.prank(users[who % 5]);
        credits.requestWithdrawal(asset(eth));
    }

    function take(uint8 who, bool eth) external {
        address u = users[who % 5];
        address a = asset(eth);
        uint256 amount = credits.accountOf(u, a).balance;
        uint256 before = eth ? u.balance : usdg.balanceOf(u);
        vm.prank(u);
        credits.withdraw(a, u);
        _must((eth ? u.balance : usdg.balanceOf(u)) - before == amount);
        takenOut[u][a] += amount;
        withdrawals++;
    }

    function collect(bool eth) external {
        credits.collect(asset(eth));
    }

    function time(uint16 secs, uint64 price) external {
        vm.warp(block.timestamp + secs);
        feed.set(int256(bound(uint256(price), 50e8, 120_000e8)), block.timestamp);
    }

    /// Three names that may become operator or payee; the owner is one of them.
    function name(uint8 i) public view returns (address) {
        return i % 3 == 0 ? owner : address(uint160(1_000 + uint256(i % 3)));
    }

    function setPair(uint8 op, uint8 to, uint8 what) external {
        what = what % 8;
        vm.startPrank(owner);
        if (what == 0) {
            credits.removeOperator();
        } else if (what < 4) {
            credits.setOperator(what == 1 ? first : name(op));
        } else if (what < 6) {
            credits.setPayee(what == 4 ? firstPayee : name(to));
        } else {
            credits.setOperator(name(op));
            credits.setPayee(name(to));
        }
        vm.stopPrank();
    }

    /// The owner takes any limit ever signed, names whom it likes and tries to charge with it, as it is or with the new names written in.
    function replay(uint256 which, uint8 op, uint8 to, uint64 spent, bool rewrite) external {
        if (limits.length == 0) return;
        which = which % limits.length;
        OmiroCredits.SpendLimit memory l = limits[which];
        vm.startPrank(owner);
        credits.setOperator(name(op));
        credits.setPayee(name(to));
        vm.stopPrank();
        bool exact = l.operator == name(op) && l.payee == name(to);
        if (rewrite) (l.operator, l.payee) = (name(op), name(to));
        uint256 before = credits.accountOf(l.user, l.asset).balance;
        vm.prank(name(op));
        (bool ok,) = address(credits)
            .call(abi.encodeCall(credits.charge, (l, uint64(bound(spent, 1, l.maxUsd)), signatures[which])));
        uint256 lost = before - credits.accountOf(l.user, l.asset).balance;
        _must(exact || (!ok && lost == 0));
        chargedTo[l.user][l.asset] += lost;
        replays++;
        if (ok) exactReplays++;
    }

    function toggle(bool open) external {
        vm.prank(owner);
        credits.setDepositsOpen(open);
    }
}

contract InvariantTest is Base {
    Handler h;

    function setUp() public override {
        super.setUp();
        h = new Handler(credits, usdg, feed, owner, operator);
        targetContract(address(h));
    }

    function _check(address asset, uint256 held, uint256 walletCap, uint256 totalCap) internal view {
        uint256 sum;
        for (uint256 i = 0; i < 5; i++) {
            address u = h.users(i);
            uint256 b = credits.accountOf(u, asset).balance;
            sum += b;
            assertLe(b, walletCap);
            assertEq(
                h.putIn(u, asset),
                b + h.takenOut(u, asset) + h.chargedTo(u, asset),
                "every unit of a user is accounted for"
            );
        }
        assertEq(sum, credits.totalCredit(asset));
        assertLe(sum, totalCap);
        assertEq(held, sum + credits.earned(asset), "the contract holds exactly credit plus uncollected charges");
    }

    function invariant_books_match_the_money() public view {
        _check(address(0), address(credits).balance, 0.02 ether, 2 ether);
        _check(address(usdg), usdg.balanceOf(address(credits)), 30e6, 3_000e6);
    }

    function invariant_no_rule_was_broken() public view {
        assertFalse(h.broken());
    }

    function afterInvariant() public {
        // Whatever happened, everyone can leave with exactly what is left.
        for (uint256 i = 0; i < 5; i++) {
            address u = h.users(i);
            address[2] memory assets = [address(0), address(usdg)];
            for (uint256 k = 0; k < 2; k++) {
                uint256 b = credits.accountOf(u, assets[k]).balance;
                if (credits.accountOf(u, assets[k]).unlockAt == 0) {
                    vm.prank(u);
                    credits.requestWithdrawal(assets[k]);
                }
                vm.warp(vm.getBlockTimestamp() + 1 hours); // via-IR may reuse block.timestamp across warps
                uint256 before = k == 0 ? u.balance : usdg.balanceOf(u);
                vm.prank(u);
                credits.withdraw(assets[k], u);
                assertEq((k == 0 ? u.balance : usdg.balanceOf(u)) - before, b);
            }
        }
    }
}
