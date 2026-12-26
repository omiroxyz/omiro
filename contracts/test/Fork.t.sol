// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";

/// Runs only with --fork-url of Robinhood Chain: real USDG, real Chainlink feed.
contract ForkTest is Test {
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant FEED = 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9;
    OmiroCredits credits;
    address user;
    uint256 key;

    function setUp() public {
        vm.skip(block.chainid != 4663 || FEED.code.length == 0);
        (user, key) = makeAddrAndKey("fork user");
        credits = new OmiroCredits(USDG, FEED, address(this), address(this), makeAddr("payee"));
    }

    function _limit(address asset, uint64 max)
        internal
        view
        returns (OmiroCredits.SpendLimit memory l, bytes memory sig)
    {
        l = OmiroCredits.SpendLimit(
            user, asset, 0, max, uint64(block.timestamp + 1 days), credits.operator(), credits.payee()
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, credits.limitDigest(l));
        sig = abi.encodePacked(r, s, v);
    }

    function test_fork_eth_cycle_at_the_live_price() public {
        vm.deal(user, 1 ether);
        vm.prank(user);
        credits.depositEth{value: 0.01 ether}();
        (OmiroCredits.SpendLimit memory l, bytes memory sig) = _limit(address(0), 1e6);
        credits.charge(l, 250_000, sig);
        uint256 price = credits.ethPrice();
        emit log_named_uint("ETH/USD (8 decimals)", price);
        assertEq(credits.earned(address(0)), uint256(250_000) * 1e20 / price);
        _leave(address(0));
        assertEq(user.balance, 1 ether - credits.earned(address(0)));
    }

    function test_fork_usdg_cycle() public {
        deal(USDG, user, 20e6);
        vm.startPrank(user);
        IERC20(USDG).approve(address(credits), 20e6);
        credits.depositUsdg(20e6);
        vm.stopPrank();
        (OmiroCredits.SpendLimit memory l, bytes memory sig) = _limit(USDG, 5e6);
        credits.charge(l, 1_234_567, sig);
        credits.collect(USDG);
        _leave(USDG);
        assertEq(IERC20(USDG).balanceOf(user), 20e6 - 1_234_567);
        assertEq(IERC20(USDG).balanceOf(address(credits)), 0);
    }

    function _leave(address asset) internal {
        vm.startPrank(user);
        credits.requestWithdrawal(asset);
        vm.warp(block.timestamp + 1 hours);
        credits.withdraw(asset, user);
        vm.stopPrank();
    }
}
