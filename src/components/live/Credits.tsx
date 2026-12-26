"use client";

import { useCallback, useEffect, useState } from "react";
import { encodeFunctionData, formatUnits, parseUnits } from "viem";
import { CHAIN, explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import { CREDITS, RULES, creditsLive } from "@/config/contracts";
import { useAccount } from "@/components/live/useAccount";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { useWallet } from "@/components/wallet/WalletProvider";
import { explain, rpcMany, waitForReceipt } from "@/lib/client";
import { ASSETS, CREDITS_ABI, ERC20_ABI, accountCall, decodeAccount, decodeFeed, decodePair, feedCall, limitForWallet, pairCalls, samePair, worthMicro, type Account, type AssetName, type Pair } from "@/lib/credits";
import { MISSING_CHARGE_USD, PAID_RESERVE_USD } from "@/lib/enclave/meter";
import { money, until } from "@/lib/words";

type Chain = { accounts: Record<AssetName, Account>; price: bigint; now: number; wallet: Record<AssetName, bigint>; allowance: bigint; pair: Pair };
const call = (to: string, data: string) => ({ method: "eth_call", params: [{ to, data }, "latest"] });

/** /credits: everything about a wallet's credit. Balances, top-ups and withdrawals go straight to the chain and need no sign-in. */
const NOT_PAYING = "Paid messages are not open yet, so this page takes no credit now.";

export function Credits() {
  const { address, onChain, sendTransaction, signTyped, switchNetwork } = useWallet();
  const { open } = useWalletModal();
  const account = useAccount();
  const [asset, setAsset] = useState<AssetName>("eth");
  const [chain, setChain] = useState<Chain | null>(null);
  const [amount, setAmount] = useState("");
  const [limit, setLimit] = useState("5");
  const [busy, setBusy] = useState("");
  const [say, setSay] = useState<{ text: string; hash?: string; bad?: boolean } | null>(null);
  const a = ASSETS[asset];

  const load = useCallback(async () => {
    if (!address || !creditsLive) return setChain(null);
    try {
      const r = await rpcMany([
        accountCall(CREDITS, address, "eth"), accountCall(CREDITS, address, "usdg"), feedCall,
        { method: "eth_getBlockByNumber", params: ["latest", false] }, { method: "eth_getBalance", params: [address, "latest"] },
        call(ASSETS.usdg.address, encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [address as `0x${string}`] })),
        call(ASSETS.usdg.address, encodeFunctionData({ abi: ERC20_ABI, functionName: "allowance", args: [address as `0x${string}`, CREDITS as `0x${string}`] })),
        ...pairCalls(CREDITS),
      ]);
      setChain({
        accounts: { eth: decodeAccount(r[0]), usdg: decodeAccount(r[1]) }, price: decodeFeed(r[2]).price, now: Number((r[3] as { timestamp: string }).timestamp),
        wallet: { eth: BigInt(r[4] as string), usdg: BigInt(r[5] as string) }, allowance: BigInt(r[6] as string), pair: decodePair(r[7], r[8]),
      });
    } catch (e) {
      setSay({ text: explain(e), bad: true });
    }
  }, [address]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    const i = setInterval(load, 20_000);
    return () => {
      clearTimeout(t);
      clearInterval(i);
    };
  }, [load]);

  const act = async (name: string, steps: () => Promise<{ text: string; hash?: string }>) => {
    setBusy(name);
    setSay(null);
    try {
      const done = await steps();
      await Promise.all([load(), account.refresh()]);
      setSay(done);
    } catch (e) {
      setSay({ text: explain(e), bad: true });
    }
    setBusy("");
  };
  const tx = async (to: string, data: string, value?: bigint) => {
    const hash = await sendTransaction({ to, data, value });
    const r = await waitForReceipt(hash);
    if (!r.ok) throw new Error("The transaction was not carried out. Nothing changed.");
    return hash;
  };
  const credits = (functionName: "depositEth" | "requestWithdrawal" | "cancelWithdrawal" | "withdraw" | "depositUsdg", args: readonly unknown[] = []) =>
    encodeFunctionData({ abi: CREDITS_ABI, functionName, args } as Parameters<typeof encodeFunctionData>[0]);

  // No money for a service that cannot be used yet. Asked again when the button is pressed; taking credit out is never blocked.
  const paying = Boolean(account.status?.payOpen);
  const topUp = () =>
    act("top", async () => {
      if (!paying) throw new Error(NOT_PAYING);
      if (!/^\d{1,6}(\.\d{1,18})?$/.test(amount)) throw new Error("Enter an amount, for example 0.005.");
      const units = parseUnits(amount, a.decimals);
      if (units === 0n) throw new Error("Enter an amount above zero.");
      if (chain && units > chain.wallet[asset]) throw new Error(`This wallet does not hold that much ${a.name} on ${CHAIN.name}.`);
      if (asset === "usdg" && chain && chain.allowance < units) await tx(a.address, encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [CREDITS as `0x${string}`, units] }));
      const hash = asset === "eth" ? await tx(CREDITS, credits("depositEth"), units) : await tx(CREDITS, credits("depositUsdg", [units]));
      setAmount("");
      return { text: `${amount} ${a.name} is in your credit.`, hash };
    });
  const signLimit = () =>
    act("limit", async () => {
      if (!paying) throw new Error(NOT_PAYING);
      const l = account.status?.ledgers?.[asset];
      if (!l || !address || !chain) throw new Error("Your credit could not be read. Reload the page.");
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(limit) || Number(limit) <= 0) throw new Error("Enter a limit in dollars, for example 5.");
      // The pair on the screen is the pair that is signed. The server compares it with the contract once more.
      const { operator, payee } = chain.pair;
      if (/^0x0{40}$/.test(operator)) throw new Error("Charging is switched off in the contract right now, so there is nobody to sign a limit for.");
      if (!samePair(chain.pair, l.pair)) throw new Error("The charging wallet or the payee is being changed. Reload in a minute.");
      const maxUsd = l.usedMicro + Math.round(Number(limit) * 1e6);
      const spend = { user: address.toLowerCase() as `0x${string}`, asset, epoch: l.epoch, maxUsd, validUntil: Math.floor(Date.now() / 1000) + 14 * 86_400, operator, payee };
      const signature = await signTyped(limitForWallet(spend, CREDITS as `0x${string}`));
      await account.saveLimit(spend, signature);
      return { text: `Done. Messages can use up to ${money(maxUsd - l.usedMicro)} more until ${until(spend.validUntil)}.` };
    });

  if (!creditsLive)
    return (
      <div className="notice-box" data-testid="credits-off">
        <b>The credits contract is not deployed yet.</b>
        <p>Its code is finished and tested; the rules on this page are the rules in that code. Until it is on {CHAIN.name} nobody can top up, and any address sent to you is not ours.</p>
      </div>
    );
  if (!address) return <div className="notice-box"><b>Connect a wallet to see your credit.</b><p>Reading costs nothing.</p><button type="button" className="btn btn-violet" onClick={open}>Connect a wallet</button></div>;
  if (!onChain) return <div className="notice-box"><b>Your wallet is on another network.</b><button type="button" className="btn btn-violet" onClick={switchNetwork}>Switch to {CHAIN.name}</button></div>;

  const acc = chain?.accounts[asset];
  const ledger = account.status?.ledgers?.[asset];
  // Six decimals, rounded down, are enough to read; the contract keeps all of them.
  const show = (v: bigint) => `${formatUnits(asset === "eth" ? v - (v % 10n ** 12n) : v, a.decimals)} ${a.name}`;
  const old = Boolean(ledger?.limit && chain && !samePair(ledger.limit, chain.pair));
  const wait = acc && acc.unlockAt > 0 && chain ? acc.unlockAt - chain.now : 0;
  return (
    <div className="credit" data-testid="credits">
      <div className="switch" role="group" aria-label="Asset">
        {(["eth", "usdg"] as const).map((x) => <button key={x} type="button" aria-pressed={asset === x} onClick={() => { setAsset(x); setAmount(""); setSay(null); }} data-testid={`asset-${x}`}>{ASSETS[x].name}</button>)}
      </div>
      <dl className="facts">
        <div><dt>Credit in the contract</dt><dd data-testid="credit-balance">{acc && chain ? `${show(acc.balance)} (${money(worthMicro(asset, acc.balance, chain.price))})` : "Reading"}</dd></div>
        <div><dt>Used and not charged yet</dt><dd>{account.signedIn && ledger ? money(ledger.openMicro) : "Sign in to see it"}</dd></div>
        <div><dt>Charged in this period</dt><dd data-testid="credit-charged">{acc ? money(acc.spentUsd) : "Reading"}</dd></div>
        <div><dt>Signed limit</dt><dd data-testid="credit-limit">{account.signedIn && ledger ? (ledger.limit ? `${money(ledger.limit.maxUsd)} in all, until ${until(ledger.limit.validUntil)}` : "None") : "Sign in to see it"}</dd></div>
        {account.signedIn ? account.status?.missing?.map((m) => <div key={m.at} data-testid="report-missing"><dt>Report missing</dt><dd>{until(m.at / 1000)}: {`$${(m.micro / 1e6).toFixed(4)}`}, the fixed sum for an answer without a usage report</dd></div>) : null}
      </dl>
      {say ? <p className={`note ${say.bad ? "bad" : "good"}`} role="status" data-testid="credit-say">{say.text} {say.hash ? <a href={explorerTx(say.hash)} target="_blank" rel="noreferrer">{shortAddress(say.hash)}</a> : null}</p> : null}
      {account.status && !paying ? <p className="note" data-testid="pay-closed">{NOT_PAYING} Taking credit out works at any time.</p> : null}
      <div className="three">
        <section>
          <h3 className="h-xs">1. Add credit</h3>
          <p>Have at least $2 in it: messages stop when less than {PAID_RESERVE_USD} is left. You can withdraw that rest.</p>
          <p>At most {asset === "eth" ? `${RULES.ethWalletCap} ETH` : `${RULES.usdgWalletCap} USDG`} per wallet. You hold {chain ? show(chain.wallet[asset]) : "…"}.</p>
          <label className="field"><span>Amount in {a.name}</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder={asset === "eth" ? "0.005" : "10"} data-testid="top-amount" /></label>
          <button type="button" className="btn btn-violet" disabled={!paying || Boolean(busy) || Boolean(acc?.unlockAt)} onClick={topUp} data-testid="top-up">{busy === "top" ? "Working" : "Add credit"}</button>
        </section>
        <section>
          <h3 className="h-xs">2. Set a limit</h3>
          <p>A signature, no transaction. Our charging wallet can take up to this sum and not more. It ends after 14 days.</p>
          {chain ? (
            <p className="note" data-testid="limit-pair">
              You sign for two addresses. Only <a href={explorerAddress(chain.pair.operator)} target="_blank" rel="noreferrer">{shortAddress(chain.pair.operator)}</a> (our server&rsquo;s wallet) may charge, and only while <a href={explorerAddress(chain.pair.payee)} target="_blank" rel="noreferrer">{shortAddress(chain.pair.payee)}</a> (ours) is the address that gets paid. If either is ever replaced, this limit stops working.
            </p>
          ) : null}
          {old ? <p className="note bad" data-testid="limit-old">One of these addresses has changed since you signed. Your old limit no longer works. Sign a new one to go on chatting, or withdraw.</p> : null}
          {account.signedIn ? (
            <>
              <label className="field"><span>Dollars from now on</span><input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.trim())} data-testid="limit-amount" /></label>
              <button type="button" className="btn btn-violet" disabled={!paying || Boolean(busy)} onClick={signLimit} data-testid="limit-sign">{busy === "limit" ? "Working" : "Sign the limit"}</button>
              <p className="fine">A lower limit does not cancel an earlier one. Only a withdrawal, or its end date, does.</p>
              <p className="fine">To start a message, {PAID_RESERVE_USD} must be left in your credit and in your limit. That is the most one message could cost. Only the real cost is taken, usually far less than a cent. If the usage report does not arrive, a message costs at most {MISSING_CHARGE_USD}.</p>
            </>
          ) : <button type="button" className="btn btn-violet" disabled={Boolean(busy) || account.status?.signInOpen === false} onClick={() => act("in", async () => { await account.signIn(); return { text: "Signed in." }; })} data-testid="credit-signin">{account.status?.signInOpen === false ? "Sign-in not configured yet" : "Sign in first"}</button>}
        </section>
        <section>
          <h3 className="h-xs">3. Take the rest back</h3>
          <p>Ask, wait one hour, take it. Nobody has to agree, and it works even if this site is gone. It ends every limit you signed for {a.name}.</p>
          {acc && acc.unlockAt === 0 ? <button type="button" className="btn btn-dark" disabled={Boolean(busy) || acc.balance === 0n} onClick={() => act("ask", async () => ({ hash: await tx(CREDITS, credits("requestWithdrawal", [a.address])), text: "The one-hour wait has started." }))} data-testid="withdraw-ask">{busy === "ask" ? "Working" : "Ask for it"}</button> : null}
          {acc && acc.unlockAt !== 0 ? (
            <div className="row">
              <button type="button" className="btn btn-violet" disabled={Boolean(busy) || wait > 0} onClick={() => act("take", async () => ({ hash: await tx(CREDITS, credits("withdraw", [a.address, address])), text: "The rest is back in your wallet." }))} data-testid="withdraw-take">{wait > 0 ? `Ready ${until(acc.unlockAt)}` : busy === "take" ? "Working" : "Take it out"}</button>
              <button type="button" className="btn btn-dark" disabled={Boolean(busy)} onClick={() => act("keep", async () => ({ hash: await tx(CREDITS, credits("cancelWithdrawal", [a.address])), text: "Your credit stays here." }))}>Keep it here</button>
            </div>
          ) : null}
        </section>
      </div>
      {account.signedIn ? <button type="button" className="link" onClick={() => void account.signOut()}>Sign out on this device</button> : null}
    </div>
  );
}
