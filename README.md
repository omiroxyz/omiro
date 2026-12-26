# OMIRO

OMIRO is a chat with an AI model for people who handle money and would rather not show their questions to the company in the middle. The model runs inside a secure enclave, a sealed-off part of a server whose code can be checked from outside. Your browser checks that enclave, seals each message to it, and only then sends it. The OMIRO server passes on ciphertext, counts what was used, and never holds the text.

Think out loud. Privately. Private AI for people who move money.

## Read this before anything else

This repository is the code of the OMIRO site and contract. It runs at https://omiro.xyz.

- **What runs today.** The enclave check runs in the browser against the provider's real enclaves, needs no account, and shows changed reports being refused. A test sentence can be sealed, sent, and its sealed reply opened. The model list and the ETH price are read live.
- **What waits for configuration.** Chat answers need an account key for the enclave provider (Tinfoil). Without it the chat says "not configured". No answer of the real model has been tested by us yet.
- **The contract is deployed, paying is not open.** `OmiroCredits` holds small prepaid credit in ETH or USDG. It is on Robinhood Chain since 26 December 2026; no top-up, charge or withdrawal had run there on that day. The credit page takes no money while paid messages are closed.
- **What privacy means here.** We cannot read messages. We do see your IP address, the time, the size, the token count and, once you connect it, your wallet. The page itself is served by us, through a network provider: a changed page could read text before sealing it. The enclave rests on AMD and NVIDIA hardware.
- **What a sealed message can cost.** Our server cannot see whether a message switches on the provider's web search, and the provider offers no setting to forbid it. So the most a message can cost by the provider's public router code and price list, $0.79, is set aside before it is sent. That rests on their code and prices, so the daily ceilings are targets, not guarantees.
- **Without a usage report.** If part of a paid answer came but the provider's report did not, the message costs a fixed $0.0042. Without an answer it costs nothing.
- **The operator key is ours.** It can charge every limit that was signed for it, in full. The contract owner cannot use such a limit for another operator or payee.
- **What nothing here claims.** Answers can be wrong and are not financial advice. Usage numbers come from the provider's report and are not proven. There has been no outside review. $OMIRO is live, nothing here needs it, and it has no promised value.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/live/` | The parts that do something: chat, enclave check, seal test, credit page. |
| `src/components/site/`, `src/components/wallet/` | Interface pieces, art and the wallet dialog. |
| `src/config/` | Name, links and token address (`brand.ts`), contract address and rules (`contracts.ts`), every price and ceiling (`limits.ts`). |
| `src/lib/enclave/` | The check and the sealed connection, run in the browser. |
| `src/lib/server/` | The relay, free messages, metering, sign-in and the operator that charges on chain. |
| `contracts/` | `OmiroCredits.sol` and its Foundry tests. |
| `scripts/` | Enclave check from the command line, deployment check, brand images, build helpers. |
| `testing/` | A stand-in enclave and store, used by tests only. |
| `public/` | Images and icons. |

## Run the tests

Node.js 22.23.4 or newer.

```
npm install
npm run typecheck
npm test
npm run check-enclave
```

`check-enclave` asks a real enclave for a fresh report, verifies it, and expects four changed reports to be refused. It needs no key.

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test --no-match-contract Fork
```

The two fork tests read the real USDG token and price feed. Start `node scripts/fork-relay.mjs` first, then run `forge test --match-contract Fork`.

### What was checked for this snapshot

26 December 2026 (UTC), Node.js 25.8.2, forge 1.5.1, macOS:

- `npm run typecheck` and `npm run lint`: no findings. `npm test`: 117 pass, 0 fail. `npm run build`: passes.
- `npm run check-enclave`: the live enclave's report accepted (router code v0.0.194, AMD SEV-SNP), four changed reports refused.
- `forge test`: 44 unit and fuzz tests and 2 invariant tests (128 runs, 8,192 calls each) pass. 2 fork tests with the real USDG and price feed pass.
- The built server as a process, stopped with SIGTERM and with SIGKILL while messages ran (after the visitor was cut off, after the page was closed, before and during an answer): bookings finished, or closed by the next server after about 30 seconds.
- In Chrome, on the production build: 16 checks, among them the live enclave check, the sealed round trip, a changed answer refused, the wallet dialog, and 15 pages at 7 widths. The page contacted no host but its own.
- In Chrome, on a local copy of Robinhood Chain with a stand-in enclave: deployment, free messages, top-ups in ETH and USDG, a signed limit, a paid message, the charge by the server, a replaced payee and a new signature, an answer cut off on the way, and both withdrawals. 35 checks pass.

Not run: a real answer from the model and a real usage report (no account key yet), the contract on the real chain, a message paid with USDG in a browser, real wallet extensions. The browser scripts are not part of this repository.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7680. With nothing configured the enclave check, the seal test, the model list and all pages work; sending chat messages, signing in and paying are switched off and say so.

## Contracts

| Contract | Address | Explorer |
|---|---|---|
| `OmiroCredits` | `0x71bc3a77da0dce690e78b1117ff6ab618bac63a8` | [source verified](https://robinhoodchain.blockscout.com/address/0x71bc3a77da0dce690e78b1117ff6ab618bac63a8) |

`OmiroCredits` keeps prepaid credit: at most 0.02 ETH and 30 USDG per wallet, 2 ETH and 3,000 USDG in all. A user signs a spending limit in dollars for one operator address and one payee address. Only that operator can charge it, up to the limit, and only while that payee is in place. Charges already collected belong to the project, which may send them to another address of its own. The owner can replace both and can stop new deposits; a limit signed for the old pair is then void until its user signs again, or until the old pair is named again. A lower limit does not cancel an earlier one: a withdrawal or its end date does. Nobody but the user can take credit out, nobody can stop that, and it takes one hour. There is no upgrade and no fee.

## Verify a deployment

```
npm run verify-deployment -- --credits 0x… --tx 0x…
```

The script compares the creation transaction and the code on Robinhood Chain with the build in this repository, checks the caps and the fields of a signed limit, and prints PASS or FAIL for each point.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- **Tinfoil** runs the enclaves: reports, the sealed chat endpoint, and the public model list with prices (kept for ten minutes). If it does not answer, nothing is sent and the page says so.
- **Robinhood Chain RPC**: balances, the credits contract, fees. The browser reads through this site's own relay, which serves a short list of calls only.
- **Chainlink ETH / USD** on Robinhood Chain values ETH credit. A price older than 25 hours is refused.
- **USDG** is counted as one dollar. That is an assumption, not something the contract checks.
- **Ceilings**: 5 free messages per visitor and 200 for the site a day, $20 of provider cost per UTC day, so two days can meet at midnight (free messages $3, free messages without a usage report $2.37, paid ones without a report $3.94, paid messages the rest, each closing on its own), one free and ten paid messages at the same moment, 48 KB per message, 2,048 tokens per answer. They are shared, so others can fill them. All in `src/config/limits.ts`.

## Token

$OMIRO is the OMIRO token on Robinhood Chain. Contract address: `0x59fd5b3ecac39068920bc1210d79cbea336cfade`, also on https://omiro.xyz/token. Other tokens with this name are not ours. It has no promised value. A discount, larger daily limits and larger models are a Concept, not built, and withdrawing credit will never depend on the token.

## Deploy your own

1. Import the repository into a Next.js host (root `./`) or build the `Dockerfile`, port 7680.
2. Set the variables you need. All are optional; a missing one switches its part off.

| Variable | What it is for | Format |
|---|---|---|
| `TINFOIL_API_KEY` | Chat answers. From the provider's dashboard; set a spending limit for the key there too. | text |
| `TINFOIL_API_KEY_FREE` | Free messages only. A second key, different from the first, with a small spending limit of its own. Without it free messages are closed. | text |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Store for sign-ins, free messages and usage (Redis REST). Without it all chat is closed. | URL, token |
| `OMIRO_OPERATOR_KEY` | Wallet that charges used credit. A wallet of its own with about 0.005 ETH for gas. What it holds is the most that gas can cost. | `0x` + 64 hex |
| `ROBINHOOD_RPC_URL` | Your own RPC endpoint. | URL |
| `TRUST_PROXY_HEADERS`, `CLIENT_IP_HEADER` | Behind a proxy that sets the visitor's address. Required there: without it all visitors count as one, and localhost names are accepted. | `1`, header name |
| `STORE_KEY_PREFIX` | Shares one store between sites. | text |

3. The site points at the contract above. For one of your own, deploy `contracts/src/OmiroCredits.sol` with these constructor values: USDG token, price feed, owner, operator, payee. Put address, block and transaction into `src/config/contracts.ts` and run `npm run verify-deployment`.
4. Let the server accept ports 80 and 443 only from your proxy's addresses (or use a tunnel). Otherwise anyone who finds the server can invent the visitor's address.
5. Give the container a stop grace period of 320 seconds (`docker stop -t 320`). A server that is told to stop finishes the messages that are running, up to five minutes. If it is killed earlier, the next one closes them from their notes within about a minute.
6. Check `/api/health` after the deployment. It lists which parts are configured, whether charges can be made now, whether the provider refused us, and whether the operator wallet holds too little or too much. Never a key.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test` and `npm run build`, and `bash setup.sh && forge test` in `contracts/` before opening a pull request. For a bug, open an issue with the expected and actual behavior and minimal steps. Keep private keys, seed phrases and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contract, the relay, metering, sign-in and the browser code are in scope; the provider's enclaves, wallets, RPC providers and explorers are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Shipped third-party files: the fonts Host Grotesk and Handjet (SIL Open Font License 1.1) and wallet logos, which belong to their projects and only identify the wallet. npm dependencies keep their own licenses. OMIRO is not affiliated with Robinhood Markets, Inc., Tinfoil, OpenAI, AMD or NVIDIA. The OMIRO name, logo and artwork belong to the project and are not licensed for reuse as a brand.
