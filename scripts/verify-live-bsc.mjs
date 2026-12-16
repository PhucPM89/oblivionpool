import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(new URL("../contracts/package.json", import.meta.url));
const { ethers } = require("ethers");

const manifestPath = path.resolve("deployments/bscTestnet.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const provider = new ethers.JsonRpcProvider(manifest.zamaProtocol.rpcUrl);

const POOL_ABI = [
  "function currentBatchId() view returns (uint256)",
  "function feeBps() view returns (uint64)",
  "function cQuote() view returns (address)",
  "function cBase() view returns (address)",
  "function lpTreasury() view returns (address)",
  "function activePendingBatches() view returns (uint256)",
  "function getBatchMeta(uint256) view returns (uint64 oraclePrice, uint64 openedAt, uint64 closesAt, uint64 settlementRequestedAt, uint32 orderCount, uint8 state, bytes32 feasibleHandle)",
  "function getLpInventoryHandles() view returns (bytes32 invQuote, bytes32 invBase)",
  "function getOrderMeta(uint256, uint256) view returns (address trader, bytes32 isBuy, bytes32 effectiveBase, bytes32 quoteAtMid, bytes32 feeQuote, bool claimed)",
];

const STATE_NAMES = ["None", "Open", "PendingDecryption", "Settled", "Refunded"];

async function main() {
  console.log("=== OblivionPool v2.0 — Independent Zero-Key BSC Testnet Auditor ===");
  const net = await provider.getNetwork();
  console.log("Connected Chain ID:", net.chainId.toString());

  const poolAddr = manifest.contracts.oblivionPool;
  const code = await provider.getCode(poolAddr);
  if (code === "0x") throw new Error("OblivionPool has no bytecode on BSC Testnet!");
  console.log("OblivionPool Bytecode:", (code.length - 2) / 2, "bytes at", poolAddr);

  const pool = new ethers.Contract(poolAddr, POOL_ABI, provider);
  const [curBatch, feeBps, cQuote, cBase, lpTreasury, pending] = await Promise.all([
    pool.currentBatchId(),
    pool.feeBps(),
    pool.cQuote(),
    pool.cBase(),
    pool.lpTreasury(),
    pool.activePendingBatches(),
  ]);

  console.log("cQuote (Zama official cUSDCMock):", cQuote);
  console.log("cBase  (cWBNB ERC-7984):         ", cBase);
  console.log("lpTreasury:                      ", lpTreasury);
  console.log("feeBps:                          ", feeBps.toString());
  console.log("currentBatchId:                  ", curBatch.toString());
  console.log("activePendingBatches:            ", pending.toString());

  if (cQuote.toLowerCase() !== manifest.zamaProtocol.cUsdcMock.toLowerCase()) {
    throw new Error("cQuote does NOT match official Zama cUSDCMock!");
  }

  const [invQ, invB] = await pool.getLpInventoryHandles();
  console.log("\nHidden LP Inventory Ciphertext Handles (opaque to public/MEV):");
  console.log("  invQuote handle:", invQ);
  console.log("  invBase  handle:", invB);

  for (let i = 1; i <= Number(curBatch); i++) {
    const m = await pool.getBatchMeta(i);
    console.log(`\nBatch #${i}: state=${STATE_NAMES[Number(m.state)]} orders=${m.orderCount} oraclePrice=$${Number(m.oraclePrice) / 1e6}`);
    console.log("  feasibleHandle:", m.feasibleHandle);
    for (let j = 0; j < Number(m.orderCount); j++) {
      const o = await pool.getOrderMeta(i, j);
      console.log(`  Order #${j}: trader=${o.trader} claimed=${o.claimed} isBuyHandle=${o.isBuy.slice(0, 18)}... baseHandle=${o.effectiveBase.slice(0, 18)}...`);
    }
  }

  if (manifest.liveE2E?.txs) {
    console.log("\nVerifying Live E2E Transaction Receipts on BSC Testnet:");
    for (const [k, hash] of Object.entries(manifest.liveE2E.txs)) {
      const rcpt = await provider.getTransactionReceipt(String(hash));
      if (!rcpt || rcpt.status !== 1) throw new Error(`TX ${k} (${hash}) failed or missing!`);
      console.log(`  [PASS] ${k}: block=${rcpt.blockNumber} gasUsed=${rcpt.gasUsed} tx=${hash}`);
    }
  }

  console.log("\nALL ZERO-KEY BSC TESTNET CHECKS PASSED!");
}

main().catch((e) => {
  console.error("AUDIT FAILED:", e);
  process.exit(1);
});
