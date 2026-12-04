// Phase 1 probe: which host/header does the key work with, and what do the endpoints return?
// Usage: node --env-file=.env scripts/probe.mjs <solana-address>
// Never prints the key. Raw responses (no secrets in them) are saved to fixtures/probe/.
import { mkdirSync, writeFileSync } from "node:fs";

const key = process.env.COINGECKO_API_KEY;
if (!key) {
  console.error("COINGECKO_API_KEY is not set (run with --env-file=.env)");
  process.exit(1);
}
const address = process.argv[2];
if (!address) {
  console.error("give a Solana address");
  process.exit(1);
}

const HOSTS = {
  pro: { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
  demo: { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
};
mkdirSync("fixtures/probe", { recursive: true });

async function call(kind, path, name) {
  const { base, header } = HOSTS[kind];
  const t0 = Date.now();
  try {
    const res = await fetch(base + path, { headers: { [header]: key, accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const rl = ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"]
      .map((h) => (res.headers.get(h) ? `${h}=${res.headers.get(h)}` : null))
      .filter(Boolean)
      .join(" ");
    if (name) writeFileSync(`fixtures/probe/${name}.json`, text);
    console.log(`[${kind}] ${path.slice(0, 90)} -> ${res.status} ${text.length}B ${Date.now() - t0}ms ${rl}`);
    return { status: res.status, text };
  } catch (e) {
    console.log(`[${kind}] ${path.slice(0, 90)} -> ERROR ${e.name}`);
    return { status: 0, text: "" };
  }
}

// 1. which host accepts the key
let kind = null;
for (const k of ["pro", "demo"]) {
  const r = await call(k, "/ping");
  if (r.status === 200) {
    kind = k;
    break;
  }
  console.log("  body:", r.text.slice(0, 160));
}
console.log("key accepted on:", kind);
if (!kind) process.exit(2);

// 2. endpoints Tidy needs
const bal = await call(kind, `/onchain/wallets/${address}/balances?networks=solana`, "wallet-balances");
if (bal.status === 200) {
  const a = JSON.parse(bal.text).data.attributes;
  const rows = a.balances || [];
  console.log("  holdings:", a.total_holdings, "balances rows:", rows.length, "with price:", rows.filter((b) => b.price_usd).length, "zero balance:", rows.filter((b) => b.balance_raw === "0").length);
  console.log("  sample keys:", Object.keys(rows[0] || {}).join(","));
} else console.log("  body:", bal.text.slice(0, 200));

await call(kind, `/simple/price?ids=solana&vs_currencies=usd,vnd,eur`, "simple-price-sol");
