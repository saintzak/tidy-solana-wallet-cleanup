import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCgClient, CgError } from "../server/cg.mjs";

const res = (status, body, headers = {}) => ({ status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: (h) => headers[h.toLowerCase()] ?? null } });

test("no key in live mode -> clear NO_KEY error", async () => {
  const cg = createCgClient({ key: "", fetchImpl: async () => res(200, {}) });
  await assert.rejects(() => cg.get("/ping"), (e) => e instanceof CgError && e.code === "NO_KEY");
});

test("retries on 429 then succeeds, receipt carries no key", async () => {
  let n = 0;
  const cg = createCgClient({ key: "CG-SECRET", backoffMs: 1, fetchImpl: async () => (++n < 3 ? res(429, "slow", { "retry-after": "0" }) : res(200, { ok: 1 })) });
  const r = await cg.get("/ping", { a: 1 });
  assert.equal(n, 3);
  assert.deepEqual(r.body, { ok: 1 });
  assert.equal(cg.receipts.length, 1);
  assert.equal(JSON.stringify(cg.receipts).includes("CG-SECRET"), false);
});

test("wrong key type (10010) switches host once", async () => {
  const urls = [];
  const cg = createCgClient({ key: "k", backoffMs: 1, fetchImpl: async (u) => (urls.push(u), urls.length === 1 ? res(401, { status: { error_code: 10010 } }) : res(200, { ok: 1 })) });
  await cg.get("/ping");
  assert.match(urls[0], /pro-api/);
  assert.match(urls[1], /^https:\/\/api\.coingecko/);
});

test("plan-restricted endpoint -> PLAN error, no retry storm", async () => {
  let n = 0;
  const cg = createCgClient({ key: "k", backoffMs: 1, fetchImpl: async () => (n++, res(403, { status: { error_code: 10005 } })) });
  await assert.rejects(() => cg.get("/x"), (e) => e.code === "PLAN");
  assert.equal(n, 1);
});

test("gives up after retries on 500", async () => {
  let n = 0;
  const cg = createCgClient({ key: "k", retries: 2, backoffMs: 1, fetchImpl: async () => (n++, res(500, "boom")) });
  await assert.rejects(() => cg.get("/x"), (e) => e.status === 500);
  assert.equal(n, 3);
});

test("record then replay returns the same body without a key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tidy-"));
  const rec = createCgClient({ key: "k", mode: "record", dir, fetchImpl: async () => res(200, { v: 42 }) });
  await rec.get("/p", { q: "1" });
  const rep = createCgClient({ key: "", mode: "replay", dir });
  const r = await rep.get("/p", { q: "1" });
  assert.deepEqual(r.body, { v: 42 });
  assert.equal(rep.receipts[0].source, "replay");
  await assert.rejects(() => rep.get("/other"), (e) => e.code === "NOT_RECORDED");
});
