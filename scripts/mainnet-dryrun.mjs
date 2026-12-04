// Proof that the cleanup transactions are valid for the REAL Solana Token programs, with no keys and no funds.
// Takes a public wallet, builds close (and burn+close) transactions for its real accounts, and asks a mainnet RPC
// to SIMULATE them (sigVerify off). Nothing is signed or sent. The owner's post-simulation balance shows the rent returned.
// Usage: node scripts/mainnet-dryrun.mjs [address] [emptyCount] [burnCount]
import { createRpc } from "../server/rpc.mjs";
import { buildCleanupTxs, serializeUnsigned } from "../server/txbuild.mjs";

const address = process.argv[2] || "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
const nEmpty = Number(process.argv[3] || 8);
const nBurn = Number(process.argv[4] || 2);
const URL_ = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const rpc = createRpc({ url: URL_ });

async function raw(method, params) {
  const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const accts = await rpc.tokenAccounts(address);
const empty = accts.filter((a) => a.amountRaw === "0" && !a.frozen && (!a.closeAuthority || a.closeAuthority === address)).slice(0, nEmpty);
const burn = accts.filter((a) => a.amountRaw !== "0" && !a.frozen && !a.delegate && (!a.closeAuthority || a.closeAuthority === address)).slice(0, nBurn);
console.log(`wallet ${address.slice(0, 4)}...${address.slice(-4)}: ${accts.length} token accounts, using ${empty.length} empty + ${burn.length} to burn`);

const { blockhash, lastValidBlockHeight } = await rpc.latestBlockhash();
const picks = [...empty.map((a) => ({ ...a, burn: false })), ...burn.map((a) => ({ ...a, burn: true }))];
const txs = buildCleanupTxs({ owner: address, accounts: picks, blockhash, lastValidBlockHeight });

let allOk = true;
let used = 0;
for (const [i, tx] of txs.entries()) {
  const n = tx.instructions.filter((ix) => ix.data[0] === 9).length;
  const group = picks.slice(used, used + n);
  used += n;
  const rent = group.reduce((s, a) => s + a.lamports, 0);
  const before = await raw("getBalance", [address, { commitment: "confirmed" }]);
  const sim = await raw("simulateTransaction", [Buffer.from(serializeUnsigned(tx)).toString("base64"), { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: [address] } }]);
  const after = sim.value.accounts?.[0]?.lamports;
  const delta = after - before.value;
  const ok = !sim.value.err && delta >= rent - 10000 && delta <= rent;
  allOk &&= ok;
  console.log(JSON.stringify({ tx: i + 1, instructions: tx.instructions.length, accounts: group.length, burns: group.filter((a) => a.burn).length, error: sim.value.err, unitsConsumed: sim.value.unitsConsumed, expectedRentLamports: rent, ownerBalanceDeltaLamports: delta, ok }));
  if (sim.value.err) console.log((sim.value.logs ?? []).slice(-4).join("\n"));
}
console.log(allOk ? "ALL SIMULATIONS PASSED" : "SOME SIMULATIONS FAILED");
process.exit(allOk ? 0 : 1);
