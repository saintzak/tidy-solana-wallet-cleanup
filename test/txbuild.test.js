import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { buildCleanupTxs, serializeUnsigned, MAX_TX_BYTES } from "../server/txbuild.mjs";

const owner = Keypair.generate().publicKey.toBase58();
const mk = (o = {}) => ({ pubkey: Keypair.generate().publicKey.toBase58(), mint: Keypair.generate().publicKey.toBase58(), program: "token", amountRaw: "0", burn: false, ...o });
const base = { owner, blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 };

test("close-only: one close instruction per account, rent destination and authority are the owner", () => {
  const [tx] = buildCleanupTxs({ ...base, accounts: [mk(), mk()] });
  assert.equal(tx.instructions.length, 2);
  for (const ix of tx.instructions) {
    assert.equal(ix.programId.equals(TOKEN_PROGRAM_ID), true);
    assert.equal(ix.keys[1].pubkey.toBase58(), owner); // destination
    assert.equal(ix.keys[2].pubkey.toBase58(), owner); // authority
    assert.equal(ix.keys[2].isSigner, true);
  }
});

test("burn comes before close for the same account, with the exact raw amount", () => {
  const a = mk({ amountRaw: "123456789012", burn: true });
  const [tx] = buildCleanupTxs({ ...base, accounts: [a] });
  assert.equal(tx.instructions.length, 2);
  assert.equal(tx.instructions[0].data[0], 8); // Burn
  assert.equal(tx.instructions[0].data.readBigUInt64LE(1), 123456789012n);
  assert.equal(tx.instructions[1].data[0], 9); // CloseAccount
});

test("Token-2022 accounts use the Token-2022 program", () => {
  const [tx] = buildCleanupTxs({ ...base, accounts: [mk({ program: "token-2022" })] });
  assert.equal(tx.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID), true);
});

test("many accounts are split into transactions that fit the size limit", () => {
  const closes = Array.from({ length: 100 }, () => mk());
  const burns = Array.from({ length: 30 }, () => mk({ amountRaw: "5", burn: true }));
  const txs = buildCleanupTxs({ ...base, accounts: [...closes, ...burns] });
  assert.ok(txs.length > 1);
  let n = 0;
  for (const tx of txs) {
    assert.ok(serializeUnsigned(tx).length <= MAX_TX_BYTES, "tx too large");
    n += tx.instructions.filter((ix) => ix.data[0] === 9).length;
  }
  assert.equal(n, 130);
});

test("no accounts -> no transactions", () => {
  assert.deepEqual(buildCleanupTxs({ ...base, accounts: [] }), []);
});
