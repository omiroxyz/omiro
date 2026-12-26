/* Stands in for src/lib/server/enclave.ts in the end-to-end build only: every call goes to the test enclave on 127.0.0.1. */
import { sendTo } from "./enclave";
import type { Send, Upstream } from "../src/lib/server/enclave";

export type { Send, Upstream };
export const send: Send = sendTo(Number(process.env.TEST_ENCLAVE_PORT ?? 7683));
export async function readAll(up: Upstream, max: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const c of up.chunks) {
    if ((size += c.byteLength) > max) return null;
    parts.push(c);
  }
  return Buffer.concat(parts);
}
