// CoinGecko REST client. Holds the key (from env), retries, records receipts, supports record/replay.
// The key is never logged, never put in a receipt, never sent to the browser.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const HOSTS = {
  pro: { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
  demo: { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hash = (s) => createHash("sha256").update(s).digest("hex");

export class CgError extends Error {
  constructor(message, { status = 0, code = null } = {}) {
    super(message);
    this.name = "CgError";
    this.status = status;
    this.code = code;
  }
}

/**
 * mode: "live" | "record" (live + save every response) | "replay" (only saved responses, no key needed)
 */
export function createCgClient({ key, plan = "pro", mode = "live", dir = "recordings", fetchImpl = fetch, retries = 3, timeoutMs = 25000, backoffMs = 600 } = {}) {
  let host = plan === "demo" ? "demo" : "pro";
  let seq = 0;
  const receipts = [];
  const raw = new Map();
  if (mode === "replay" || mode === "record") mkdirSync(dir, { recursive: true });

  const fileFor = (url) => join(dir, `cg-${hash(url).slice(0, 24)}.json`);

  async function get(path, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();
    const rel = path + (qs ? `?${qs}` : "");
    const id = `c${++seq}`;
    const mkReceipt = (extra) => ({ id, endpoint: path, params, fetchedAt: new Date().toISOString(), source: mode, ...extra });

    if (mode === "replay") {
      const f = fileFor(rel);
      if (!existsSync(f)) throw new CgError(`No recorded response for ${rel}. Run once in live mode with a key to record it.`, { status: 0, code: "NOT_RECORDED" });
      const rec = JSON.parse(readFileSync(f, "utf8"));
      receipts.push(mkReceipt({ status: rec.status, fetchedAt: rec.fetchedAt, bodySha256: hash(rec.body), source: "replay" }));
      raw.set(id, rec.body);
      return { id, body: JSON.parse(rec.body) };
    }

    if (!key) throw new CgError("COINGECKO_API_KEY is not set. Add it to .env or use TIDY_MODE=replay.", { code: "NO_KEY" });

    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const h = HOSTS[host];
        const res = await fetchImpl(h.base + rel, { headers: { [h.header]: key, accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
        const text = await res.text();
        if (res.status === 200) {
          receipts.push(mkReceipt({ status: 200, bodySha256: hash(text) }));
          raw.set(id, text);
          if (mode === "record") writeFileSync(fileFor(rel), JSON.stringify({ url: rel, status: 200, fetchedAt: new Date().toISOString(), body: text }));
          return { id, body: JSON.parse(text) };
        }
        let code = null;
        try {
          code = JSON.parse(text)?.status?.error_code ?? JSON.parse(text)?.error_code ?? null;
        } catch {}
        // wrong key type for this host: switch once, no sleep
        if (res.status === 401 && (code === 10010 || code === 10011) && attempt === 0) {
          host = host === "pro" ? "demo" : "pro";
          continue;
        }
        if (res.status === 429 || res.status >= 500) {
          lastErr = new CgError(`CoinGecko answered ${res.status}`, { status: res.status, code });
          const ra = Number(res.headers.get("retry-after"));
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10000) : backoffMs * 2 ** attempt);
          continue;
        }
        if (res.status === 403 || code === 10005) throw new CgError("This CoinGecko endpoint is not available on your plan.", { status: res.status, code: "PLAN" });
        throw new CgError(`CoinGecko answered ${res.status}`, { status: res.status, code });
      } catch (e) {
        if (e instanceof CgError && !(e.status === 429 || e.status >= 500)) throw e;
        lastErr = e instanceof CgError ? e : new CgError(`CoinGecko request failed (${e.name})`, { code: "NETWORK" });
        await sleep(backoffMs * 2 ** attempt);
      }
    }
    throw lastErr;
  }

  return { get, receipts, raw, get mode() { return mode; } };
}
