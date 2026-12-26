// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {OmiroCredits} from "../src/OmiroCredits.sol";

contract TestUsdg is ERC20("Test dollar", "TUSD") {
    uint256 public skim;

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setSkim(uint256 v) external {
        skim = v;
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        super.transferFrom(from, to, amount);
        if (skim != 0) _burn(to, skim);
        return true;
    }
}

contract TestFeed {
    int256 public answer = 1_600e8;
    uint256 public updatedAt = block.timestamp;

    function set(int256 a, uint256 t) external {
        answer = a;
        updatedAt = t;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

abstract contract Base is Test {
    OmiroCredits credits;
    TestUsdg usdg;
    TestFeed feed;
    address owner = makeAddr("owner");
    address operator = makeAddr("operator");
    address payee = makeAddr("payee");
    address user;
    uint256 userKey;
    address constant ETH = address(0);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usdg = new TestUsdg();
        feed = new TestFeed();
        credits = new OmiroCredits(address(usdg), address(feed), owner, operator, payee);
        (user, userKey) = makeAddrAndKey("user");
        vm.deal(user, 10 ether);
        usdg.mint(user, 1_000e6);
        vm.prank(user);
        usdg.approve(address(credits), type(uint256).max);
    }

    function limitFor(address who, address asset, uint64 maxUsd)
        internal
        view
        returns (OmiroCredits.SpendLimit memory)
    {
        return OmiroCredits.SpendLimit(
            who,
            asset,
            credits.accountOf(who, asset).epoch,
            maxUsd,
            uint64(block.timestamp + 7 days),
            credits.operator(),
            credits.payee()
        );
    }

    function sign(uint256 key, OmiroCredits.SpendLimit memory l) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, credits.limitDigest(l));
        return abi.encodePacked(r, s, v);
    }

    function depositEth(address who, uint256 amount) internal {
        vm.prank(who);
        credits.depositEth{value: amount}();
    }

    function depositUsdg(address who, uint256 amount) internal {
        vm.prank(who);
        credits.depositUsdg(amount);
    }

    function charge(OmiroCredits.SpendLimit memory l, uint64 spent, bytes memory sig) internal {
        vm.prank(operator);
        credits.charge(l, spent, sig);
    }
}
