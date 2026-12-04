import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeWallet, InputError } from "../server/analyze.mjs";
import { isAddress } from "../server/rpc.mjs";

const ADDR = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
const acct = (mint, amountRaw, o = {}) => ({ pubkey: "P" + mint, mint, amountRaw, decimals: 6, frozen: false, lamports: 2039280, program: "token", ...o });
const fakeRpc = (accounts) => ({ tokenAccounts: async () => accounts });
const fakeCg = ({ balances = [], total = balances.length, tokens = [], pages = null, sol = { usd: 100, vnd: 2_500_000 } } = {}) => {
  const receipts = [];
  return {
    mode: "test",
    receipts,
    get: async (path, params = {}) => {
      const id = `c${receipts.length + 1}`;
      receipts.push({ id, endpoint: path, params, fetchedAt: "t", status: 200, bodySha256: "h", source: "test" });
      if (path.includes("/balances")) {
        const rows = pages ? pages[params.page - 1] ?? [] : balances;
        return { id, body: { data: { attributes: { total_holdings: total, balances: rows } } } };
      }
      if (path.includes("/tokens/multi/")) {
        const asked = path.split("/tokens/multi/")[1].split(",");
        return { id, body: { data: tokens.filter((t) => asked.includes(t.address)).map((t) => ({ attributes: t })) } };
      }
      return { id, body: { solana: sol } };
    },
  };
};
const bal = (address, o = {}) => ({ address, symbol: "AAA", name: "Aaa", price_usd: "1", value_usd: "2", coingecko_coin_id: "aaa", total_reserve_in_usd: "1000000", ...o });

test("address validation", () => {
  assert.equal(isAddress(ADDR), true);
  for (const bad of ["", "abc", "0OIl" + "1".repeat(40), null, ADDR + "x".repeat(10)]) assert.equal(isAddress(bad), false);
});

test("invalid address -> InputError, no network use", async () => {
  await assert.rejects(() => analyzeWallet({ address: "nope", cg: fakeCg(), rpc: fakeRpc([]) }), InputError);
});

test("empty wallet -> zero rows, zero reclaim, no balances call", async () => {
  const cg = fakeCg();
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([]) });
  assert.equal(r.rows.length, 0);
  assert.equal(r.summary.safeReclaim.lamports, "0");
  assert.ok(!cg.receipts.some((x) => x.endpoint.includes("/balances")));
});

test("join: empty reclaim, junk burnable, keep untouched; SOL/USD/local values computed", async () => {
  const accounts = [acct("M1", "0"), acct("M2", "5000000"), acct("M3", "9")];
  const cg = fakeCg({ balances: [bal("M2", { price_usd: "10", value_usd: "50" })] });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc(accounts), currency: "vnd" });
  const v = Object.fromEntries(r.rows.map((x) => [x.mint, x.verdict]));
  assert.deepEqual(v, { M1: "EMPTY", M2: "KEEP", M3: "UNPRICED" });
  assert.equal(r.summary.safeReclaim.lamports, "2039280");
  assert.equal(r.summary.optInReclaim.lamports, "2039280");
  assert.ok(Math.abs(r.summary.safeReclaim.usd - 0.2039280) < 1e-9);
  assert.ok(Math.abs(r.summary.safeReclaim.local - 0.00203928 * 2_500_000) < 1e-6);
  assert.equal(r.rows.find((x) => x.mint === "M2").receipt, "c1");
});

test("value is this account's amount x price, not the wallet's whole holding of the mint", async () => {
  // wallet holds 1,000,000 of M2 in total (value_usd 1e6), this account holds 3 tokens at $1
  const cg = fakeCg({ balances: [bal("M2", { price_usd: "1", value_usd: "1000000" })] });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([acct("M2", "3000000")]) });
  assert.ok(Math.abs(r.rows[0].valueUsd - 3) < 1e-9);
});

test("token missing from the balances call is looked up by address; found -> judged by its market", async () => {
  const cg = fakeCg({ balances: [], tokens: [{ address: "M5", symbol: "FIVE", name: "Five", price_usd: "2", coingecko_coin_id: "five", total_reserve_in_usd: "5000000" }] });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([acct("M5", "10000000"), acct("M6", "1")]) });
  const v = Object.fromEntries(r.rows.map((x) => [x.mint, x.verdict]));
  assert.equal(v.M5, "KEEP"); // 10 tokens x $2 = $20
  assert.equal(v.M6, "UNPRICED"); // looked up, CoinGecko has no pool for it
  assert.ok(cg.receipts.some((x) => x.endpoint.includes("/tokens/multi/")));
});

test("NFT-like accounts are never looked up or burnable", async () => {
  const cg = fakeCg();
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([acct("NFT", "1", { decimals: 0 })]) });
  assert.equal(r.rows[0].verdict, "COLLECTIBLE");
  assert.equal(r.rows[0].burnable, false);
  assert.ok(!cg.receipts.some((x) => x.endpoint.includes("/tokens/multi/")));
});

test("tokens over the lookup cap are UNCHECKED, never burnable", async () => {
  const accounts = Array.from({ length: 205 }, (_, i) => acct("X" + i, "7"));
  const cg = fakeCg({ balances: [bal("OTHER")], total: 900 });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc(accounts) });
  assert.equal(r.coverage.partial, true);
  assert.equal(r.coverage.lookedUp, 200);
  assert.equal(r.coverage.notLookedUp, 5);
  const unchecked = r.rows.filter((x) => x.verdict === "UNCHECKED");
  assert.equal(unchecked.length, 5);
  assert.ok(unchecked.every((x) => !x.burnable));
  assert.equal(cg.receipts.filter((x) => x.endpoint.includes("/tokens/multi/")).length, 4);
});

test("missing total_holdings: a full page means more may exist, so keep paging and mark partial", async () => {
  const page = (p) => Array.from({ length: 100 }, (_, i) => bal(`P${p}_${i}`));
  const cg = fakeCg({ pages: [page(1), page(2), page(3), page(4), page(5)], total: null });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([acct("M1", "0")]) });
  assert.equal(cg.receipts.filter((x) => x.endpoint.includes("/balances")).length, 5);
  assert.equal(r.coverage.partial, true);
});

test("missing total_holdings with a short page -> complete, not partial", async () => {
  const cg = fakeCg({ balances: [bal("M2")], total: null });
  const r = await analyzeWallet({ address: ADDR, cg, rpc: fakeRpc([acct("M2", "5")]) });
  assert.equal(r.coverage.partial, false);
});
