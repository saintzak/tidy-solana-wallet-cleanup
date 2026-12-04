// Builds unsigned cleanup transactions: [burn +] close for each chosen token account.
// Rent always goes back to the owner. Nothing here signs or sends.
import { PublicKey, Transaction } from "@solana/web3.js";
import { createBurnInstruction, createCloseAccountInstruction, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";

export const MAX_TX_BYTES = 1232;
const CLOSE_ONLY_PER_TX = 18;
const BURN_PER_TX = 7;

const programOf = (a) => (a.program === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID);

/**
 * accounts: [{ pubkey, mint, program, amountRaw, burn }]  (burn=true means burn the balance first)
 * Returns Transaction[] (unsigned, feePayer = owner, blockhash set).
 */
export function buildCleanupTxs({ owner, accounts, blockhash, lastValidBlockHeight }) {
  const ownerKey = new PublicKey(owner);
  const groups = [];
  let cur = [];
  let weight = 0;
  for (const a of accounts) {
    const w = a.burn ? 1 / BURN_PER_TX : 1 / CLOSE_ONLY_PER_TX;
    if (weight + w > 1 + 1e-9) {
      groups.push(cur);
      cur = [];
      weight = 0;
    }
    cur.push(a);
    weight += w;
  }
  if (cur.length) groups.push(cur);

  return groups.map((g) => {
    const tx = new Transaction({ feePayer: ownerKey, blockhash, lastValidBlockHeight });
    for (const a of g) {
      const acc = new PublicKey(a.pubkey);
      const programId = programOf(a);
      if (a.burn) tx.add(createBurnInstruction(acc, new PublicKey(a.mint), ownerKey, BigInt(a.amountRaw), [], programId));
      tx.add(createCloseAccountInstruction(acc, ownerKey, ownerKey, [], programId));
    }
    return tx;
  });
}

export const serializeUnsigned = (tx) => tx.serialize({ requireAllSignatures: false, verifySignatures: false });
