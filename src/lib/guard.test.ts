import { test } from "node:test";
import assert from "node:assert/strict";
import { allowPublic } from "./guard";

const from = (ip: string) => new Request("http://x/", { headers: { "x-forwarded-for": ip } });

test("rotating addresses inside one network does not pass the public limit for ever", async () => {
  process.env.TRUST_PROXY_HEADERS = "1";
  let v4 = 0;
  for (let i = 1; i <= 60; i++) if (await allowPublic(null, from(`203.0.113.${i}`), "g4", 2, 1000)) v4++;
  assert.equal(v4, 32); // 16 x the limit of one address
  let v6 = 0;
  for (let i = 1; i <= 60; i++) if (await allowPublic(null, from(`2001:db8:7:${i.toString(16)}::1`), "g6", 2, 1000)) v6++;
  assert.equal(v6, 32);
  assert.equal(await allowPublic(null, from("203.0.114.1"), "g4", 2, 1000), true);
});
