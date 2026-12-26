#!/usr/bin/env node
// Local HTTP door to the official Robinhood Chain RPC for fork tests (some networks answer its hostname with a wrong address).
//   node scripts/fork-relay.mjs [port]
import http from "node:http";
import { rpcRaw } from "./rhrpc.mjs";
const port = Number(process.argv[2] ?? 7682);
http.createServer(async (q, r) => {
  const c = [];
  for await (const b of q) c.push(b);
  try {
    const out = await rpcRaw(Buffer.concat(c).toString());
    r.setHeader("content-type", "application/json");
    r.end(out);
  } catch {
    r.statusCode = 502;
    r.end("{}");
  }
}).listen(port, "127.0.0.1", () => console.log(`relay on ${port}`));
