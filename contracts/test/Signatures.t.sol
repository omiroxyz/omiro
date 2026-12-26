// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {OmiroCredits} from "../src/OmiroCredits.sol";
import {Base} from "./Base.sol";

/// The list the server's own test uses (src/lib/server/signature.test.ts), put before the real charge().
contract SignaturesTest is Base {
    address constant AT = 0x00000000000000000000000000000000000c4Ed1;

    function test_server_and_contract_agree_on_every_signature() public {
        vm.chainId(4663);
        address op = 0x0B0b0b0b0B0B0B0B0b0b0b0b0B0B0B0B0B0b0B0b;
        address pay = 0x0C0c0C0c0c0c0c0c0c0c0C0C0C0c0c0C0c0c0c0c;
        deployCodeTo("OmiroCredits.sol:OmiroCredits", abi.encode(address(usdg), address(feed), owner, op, pay), AT);
        credits = OmiroCredits(AT);

        string memory json = vm.readFile("test/signatures.json");
        address who = vm.parseJsonAddress(json, ".user");
        string[] memory names = vm.parseJsonStringArray(json, ".names");
        uint256[] memory maxUsd = vm.parseJsonUintArray(json, ".maxUsd");
        bytes[] memory raw = vm.parseJsonBytesArray(json, ".raw");
        bytes[] memory stored = vm.parseJsonBytesArray(json, ".stored");
        vm.deal(who, 1 ether);
        depositEth(who, 0.01 ether);

        uint256 yes;
        for (uint256 i = 0; i < names.length; i++) {
            OmiroCredits.SpendLimit memory l = OmiroCredits.SpendLimit(
                who, ETH, 0, uint64(maxUsd[i]), uint64(1_800_000_000 + 7 days), op, pay
            );
            bool kept = stored[i].length != 0;
            if (kept) yes++;
            assertEq(_charges(op, l, stored[i]), kept, string.concat("stored form: ", names[i]));
            // As sent, only the one form counts here. That is why the server must never keep any other.
            assertEq(_charges(op, l, raw[i]), kept && keccak256(raw[i]) == keccak256(stored[i]), names[i]);
        }
        assertEq(yes, 10);
        assertEq(names.length, 48);
    }

    function _charges(address op, OmiroCredits.SpendLimit memory l, bytes memory sig) private returns (bool ok) {
        uint256 snap = vm.snapshotState();
        vm.prank(op);
        try credits.charge(l, 1_000_000, sig) {
            ok = true;
        } catch (bytes memory why) {
            assertEq(bytes4(why), OmiroCredits.BadSignature.selector, "refused for the signature, not something else");
        }
        vm.revertToState(snap);
    }
}
