import { hashTypedData, hexToBytes, bytesToHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { limitTypedData, type SpendLimit } from "@/lib/credits";

/*
 * One list of ordinary and odd signatures over the same spending limits, for the server's test and the contract's test
 * (contracts/test/Signatures.t.sol reads it from contracts/test/signatures.json). Fixed test key, fixed contract address.
 */
export const CONTRACT = "0x00000000000000000000000000000000000c4ed1";
const KEY = `0x${"11".repeat(32)}` as const;
const OTHER = `0x${"22".repeat(32)}` as const;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const hex32 = (n: bigint) => n.toString(16).padStart(64, "0");
const user = privateKeyToAccount(KEY).address.toLowerCase() as `0x${string}`;
const limitOf = (maxUsd: number): SpendLimit => ({ user, asset: "eth", epoch: 0, maxUsd, validUntil: 1_800_000_000 + 7 * 86_400, operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` });

export type Odd = { name: string; maxUsd: number; user: string; digest: Hex; raw: Hex };
export async function oddSignatures(): Promise<Odd[]> {
  const out: Odd[] = [];
  const parities = new Set<number>();
  // Two limits, one whose signature has v 27 and one with v 28, so every rule is tried with both.
  for (let maxUsd = 5_000_000; parities.size < 2; maxUsd++) {
    const digest = hashTypedData(limitTypedData(limitOf(maxUsd), CONTRACT));
    const sig = await privateKeyToAccount(KEY).sign({ hash: digest });
    const b = hexToBytes(sig);
    const [r, s, v] = [BigInt(bytesToHex(b.subarray(0, 32))), BigInt(bytesToHex(b.subarray(32, 64))), b[64]];
    if (parities.has(v)) continue;
    parities.add(v);
    const j = (R: bigint, S: bigint, V: number): Hex => `0x${hex32(R)}${hex32(S)}${V.toString(16).padStart(2, "0")}`;
    const add = (name: string, raw: Hex) => out.push({ name: `v${v}: ${name}`, maxUsd, user, digest, raw });
    add("ordinary", sig);
    add("v as 0 or 1", j(r, s, v - 27));
    add("other v", j(r, s, 55 - v));
    add("high s with the matching v", j(r, N - s, 55 - v));
    add("high s with the matching v as 0 or 1", j(r, N - s, 28 - v));
    add("high s with the old v", j(r, N - s, v));
    add("64-byte form", `0x${hex32(r)}${hex32(s | (BigInt(v - 27) << 255n))}`);
    add("64-byte form with the other parity", `0x${hex32(r)}${hex32(s | (BigInt(28 - v) << 255n))}`);
    for (const V of [2, 26, 29, 35, 255]) add(`v ${V}`, j(r, s, V));
    add("r zero", j(0n, s, v));
    add("s zero", j(r, 0n, v));
    add("r at the group order", j(N, s, v));
    add("s at the group order", j(r, N, v));
    add("s above the group order", j(r, N + 1n, v));
    add("one byte more", `${sig}00`);
    add("63 bytes", sig.slice(0, 2 + 126) as Hex);
    add("twice", `${sig}${sig.slice(2)}`);
    add("zeros", `0x${"00".repeat(65)}`);
    add("another key", await privateKeyToAccount(OTHER).sign({ hash: digest }));
    add("another text", await privateKeyToAccount(KEY).sign({ hash: `0x${"5a".repeat(32)}` }));
  }
  return out;
}
