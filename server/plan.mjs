// From a fresh analysis + the user's picks, produce unsigned transactions with a dry-run each.
// The server re-derives what is allowed; the browser's claim about an account is never trusted.
import { analyzeWallet, InputError } from "./analyze.mjs";
import { buildCleanupTxs, serializeUnsigned } from "./txbuild.mjs";

export async function planCleanup({ address, close = [], burn = [], confirmBurn = false, cg, rpc }) {
  if (!Array.isArray(close) || !Array.isArray(burn)) throw new InputError("close and burn must be lists.");
  if (close.length + burn.length === 0) throw new InputError("Pick at least one account.");
  if (close.length + burn.length > 400) throw new InputError("Pick at most 400 accounts at a time.");
  if (burn.length && confirmBurn !== true) throw new InputError("Burning is permanent. Confirm it first.");

  const report = await analyzeWallet({ address, cg, rpc });
  const byPubkey = new Map(report.rows.map((r) => [r.pubkey, r]));
  const refused = [];
  const accounts = [];
  const seen = new Set();
  for (const [list, wantBurn] of [[close, false], [burn, true]]) {
    for (const pk of list) {
      const r = byPubkey.get(pk);
      if (seen.has(pk)) continue;
      seen.add(pk);
      const allowed = r && (wantBurn ? r.burnable : r.closable);
      if (!allowed) {
        refused.push({ pubkey: pk, reason: r ? `Not allowed for verdict ${r.verdict}.` : "Not a token account of this wallet." });
        continue;
      }
      accounts.push({ pubkey: pk, mint: r.mint, program: r.program, amountRaw: r.amountRaw, burn: wantBurn, reclaimLamports: r.reclaimLamports, verdict: r.verdict });
    }
  }
  if (refused.length) throw Object.assign(new InputError("Some picks are not allowed."), { refused });

  const { blockhash, lastValidBlockHeight } = await rpc.latestBlockhash();
  // Token-2022 accounts go in their own transactions: one that cannot close (an extension holding fees, say)
  // must not take ordinary accounts down with it in the dry run.
  const ordered = [...accounts.filter((a) => a.program !== "token-2022"), ...accounts.filter((a) => a.program === "token-2022")];
  const txs = ["token", "token-2022"].flatMap((p) => {
    const part = ordered.filter((a) => (a.program === "token-2022") === (p === "token-2022"));
    return part.length ? buildCleanupTxs({ owner: address, accounts: part, blockhash, lastValidBlockHeight }) : [];
  });
  let groupStart = 0;
  const transactions = [];
  for (const tx of txs) {
    const n = tx.instructions.filter((ix) => ix.data[0] === 9).length;
    const group = ordered.slice(groupStart, groupStart + n);
    groupStart += n;
    const base64 = Buffer.from(serializeUnsigned(tx)).toString("base64");
    const simulation = await rpc.simulate(base64);
    transactions.push({ base64, accounts: group.map((a) => ({ pubkey: a.pubkey, burn: a.burn, verdict: a.verdict })), reclaimLamports: group.reduce((s, a) => s + a.reclaimLamports, 0), simulation });
  }
  const passed = transactions.filter((t) => t.simulation.ok);
  return {
    address,
    transactions,
    totalReclaimLamports: transactions.reduce((s, t) => s + t.reclaimLamports, 0),
    passedReclaimLamports: passed.reduce((s, t) => s + t.reclaimLamports, 0),
    passedAccounts: passed.reduce((s, t) => s + t.accounts.length, 0),
  };
}
