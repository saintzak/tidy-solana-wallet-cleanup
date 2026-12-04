// Minimal Solana JSON-RPC reader: token accounts of an owner (classic Token and Token-2022).
// Supports the same record/replay modes as the CoinGecko client so judges can run without any network key.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hash } from "./cg.mjs";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s) => typeof s === "string" && B58.test(s);

export function createRpc({ url = "https://api.mainnet-beta.solana.com", mode = "live", dir = "recordings", fetchImpl = fetch, retries = 3, backoffMs = 600 } = {}) {
  if (mode === "record" || mode === "replay") mkdirSync(dir, { recursive: true });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function call(method, params) {
    const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const f = join(dir, `rpc-${hash(payload).slice(0, 24)}.json`);
    if (mode === "replay") {
      if (!existsSync(f)) throw new Error(`No recorded RPC response for ${method}`);
      return JSON.parse(readFileSync(f, "utf8")).result;
    }
    let last;
    for (let i = 0; i <= retries; i++) {
      try {
        const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: AbortSignal.timeout(25000) });
        if (res.status === 429 || res.status >= 500) throw new Error(`RPC ${res.status}`);
        const j = await res.json();
        if (j.error) throw Object.assign(new Error(j.error.message || "RPC error"), { fatal: true });
        if (mode === "record") writeFileSync(f, JSON.stringify({ method, result: j.result }));
        return j.result;
      } catch (e) {
        last = e;
        if (e.fatal) break;
        await sleep(backoffMs * 2 ** i);
      }
    }
    throw new Error(`Solana RPC failed: ${last?.message || "unknown"}`);
  }

  /** All token accounts of `owner`, normalised. */
  async function tokenAccounts(owner) {
    const out = [];
    for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
      const r = await call("getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }]);
      for (const { pubkey, account } of r?.value ?? []) {
        const info = account?.data?.parsed?.info;
        if (!info?.mint || !info?.tokenAmount) continue; // not a token account we understand
        out.push({
          pubkey,
          mint: info.mint,
          amountRaw: String(info.tokenAmount.amount),
          decimals: info.tokenAmount.decimals,
          frozen: info.state === "frozen",
          lamports: account.lamports,
          program: programId === TOKEN_PROGRAM ? "token" : "token-2022",
          owner,
          closeAuthority: info.closeAuthority ?? null,
          delegate: info.delegate ?? null,
        });
      }
    }
    return out;
  }

  async function solBalance(owner) {
    const r = await call("getBalance", [owner, { commitment: "confirmed" }]);
    return r?.value ?? 0;
  }

  async function latestBlockhash() {
    const r = await call("getLatestBlockhash", [{ commitment: "confirmed" }]);
    return { blockhash: r.value.blockhash, lastValidBlockHeight: r.value.lastValidBlockHeight };
  }

  /** Dry run of an unsigned transaction (base64). No signature needed, nothing is sent. */
  async function simulate(txBase64) {
    const r = await call("simulateTransaction", [txBase64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
    return { ok: !r.value.err, err: r.value.err ?? null, unitsConsumed: r.value.unitsConsumed ?? null, logs: (r.value.logs ?? []).slice(-6) };
  }

  return { tokenAccounts, solBalance, latestBlockhash, simulate, get mode() { return mode; } };
}
