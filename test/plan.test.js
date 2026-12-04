import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey } from "@solana/web3.js";
import { planCleanup } from "../server/plan.mjs";
import { InputError } from "../server/analyze.mjs";

const k = () => Keypair.generate().publicKey.toBase58();
const OWNER = k();
const mk = (amountRaw) => ({ pubkey: k(), mint: k(), amountRaw, decimals: 6, frozen: false, lamports: 2039280, program: "token", owner: OWNER, closeAuthority: null });
const empty = mk("0");
const junk = mk("77"); // no market row -> UNPRICED, burnable
const keep = mk("5000000");

const cg = {
  mode: "test",
  receipts: [],
  get: async (path) => (path.includes("/balances")
    ? { id: "c1", body: { data: { attributes: { total_holdings: 1, balances: [{ address: keep.mint, symbol: "KEP", name: "Keep", price_usd: "20", value_usd: "100", coingecko_coin_id: "kep", total_reserve_in_usd: "1e9" }] } } } }
    : { id: "c2", body: { solana: { usd: 100 } } }),
};
const sims = [];
const rpc = {
  tokenAccounts: async () => [empty, junk, keep],
  latestBlockhash: async () => ({ blockhash: k(), lastValidBlockHeight: 10 }),
  simulate: async (b64) => (sims.push(b64), { ok: true, err: null, unitsConsumed: 1000, logs: [] }),
};

test("closing an empty account builds a simulated tx and reports reclaim", async () => {
  const r = await planCleanup({ address: OWNER, close: [empty.pubkey], cg, rpc });
  assert.equal(r.transactions.length, 1);
  assert.equal(r.totalReclaimLamports, 2039280);
  assert.equal(r.transactions[0].simulation.ok, true);
  assert.equal(sims.length, 1);
});

test("a KEEP account can never be closed or burned, even if the client asks", async () => {
  await assert.rejects(() => planCleanup({ address: OWNER, close: [keep.pubkey], cg, rpc }), (e) => e instanceof InputError && e.refused[0].pubkey === keep.pubkey);
  await assert.rejects(() => planCleanup({ address: OWNER, burn: [keep.pubkey], confirmBurn: true, cg, rpc }), (e) => e.refused?.length === 1);
});

test("a token with balance cannot be 'closed' without burn; an unknown pubkey is refused", async () => {
  await assert.rejects(() => planCleanup({ address: OWNER, close: [junk.pubkey], cg, rpc }), (e) => e.refused?.length === 1);
  await assert.rejects(() => planCleanup({ address: OWNER, close: [k()], cg, rpc }), (e) => e.refused?.length === 1);
});

test("burn needs explicit confirmation, then succeeds for burnable junk", async () => {
  await assert.rejects(() => planCleanup({ address: OWNER, burn: [junk.pubkey], cg, rpc }), /Confirm/);
  const r = await planCleanup({ address: OWNER, burn: [junk.pubkey], confirmBurn: true, cg, rpc });
  assert.equal(r.transactions[0].accounts[0].burn, true);
});

test("Token-2022 accounts get their own transaction; a failed dry run is left out of the passed totals", async () => {
  const e1 = mk("0");
  const e2 = { ...mk("0"), program: "token-2022" };
  const t22 = Buffer.from(new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb").toBytes());
  // the dry run fails for any transaction that touches the Token-2022 program
  const rpc2 = { ...rpc, tokenAccounts: async () => [e2, e1, keep], simulate: async (b64) => ({ ok: !Buffer.from(b64, "base64").includes(t22), err: null }) };
  const r = await planCleanup({ address: OWNER, close: [e2.pubkey, e1.pubkey], cg, rpc: rpc2 });
  assert.equal(r.transactions.length, 2);
  assert.equal(r.transactions[0].accounts[0].pubkey, e1.pubkey); // ordinary Token program first
  assert.equal(r.transactions[0].simulation.ok, true);
  assert.equal(r.transactions[1].accounts[0].pubkey, e2.pubkey);
  assert.equal(r.transactions[1].simulation.ok, false);
  assert.equal(r.totalReclaimLamports, 2 * 2039280);
  assert.equal(r.passedReclaimLamports, 2039280);
  assert.equal(r.passedAccounts, 1);
});

test("empty selection and oversize selection are rejected", async () => {
  await assert.rejects(() => planCleanup({ address: OWNER, cg, rpc }), InputError);
  await assert.rejects(() => planCleanup({ address: OWNER, close: Array.from({ length: 401 }, k), cg, rpc }), /at most 400/);
});
