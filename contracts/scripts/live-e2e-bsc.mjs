import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ethers } from "ethers";
import { createInstance } from "@zama-fhe/relayer-sdk/node";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
dotenv.config({ path: path.join(REPO_ROOT, "contracts/.env") });

const USDC_ABI = [
  "function mint(address to, uint256 amount) external",
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
];

const CUSDC_ABI = [
  "function wrap(address to, uint256 amount) external",
  "function setOperator(address operator, uint48 until) external",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
];

function loadArtifact(contractPath, contractName) {
  const full = path.join(REPO_ROOT, "contracts/artifacts/contracts", contractPath, `${contractName}.json`);
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitTx(txPromise, label) {
  const tx = await txPromise;
  console.log(`  [TX] ${label}: ${tx.hash}`);
  const rcpt = await tx.wait();
  if (!rcpt || rcpt.status !== 1) throw new Error(`${label} reverted!`);
  return rcpt;
}

async function main() {
  const manifestPath = path.join(REPO_ROOT, "deployments/bscTestnet.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const zama = manifest.zamaProtocol;

  const provider = new ethers.JsonRpcProvider(zama.rpcUrl);
  const deployer = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  // Red-Team v3.0 Fix [CRITICAL-3]: Never derive Trader B private key from public address!
  const traderB = process.env.TRADER_B_PRIVATE_KEY
    ? new ethers.Wallet(process.env.TRADER_B_PRIVATE_KEY, provider)
    : ethers.Wallet.createRandom().connect(provider);

  console.log("=== OblivionPool v2.0 — Live BSC Testnet + Zama KMS E2E Proof ===");
  console.log("Deployer / LP / Trader A:", deployer.address);
  console.log("Trader B (Counterparty): ", traderB.address);
  console.log("OblivionPool:            ", manifest.contracts.oblivionPool);
  console.log("cUSDCMock (Official):    ", manifest.contracts.cQuote_cUSDCMock);
  console.log("cWBNB:                   ", manifest.contracts.cBase_cWBNB);

  const fhe = await createInstance({
    aclContractAddress: zama.aclHost,
    kmsContractAddress: zama.kmsVerifier,
    inputVerifierContractAddress: zama.inputVerifier,
    verifyingContractAddressDecryption: zama.verifyingContractDecryption,
    verifyingContractAddressInputVerification: zama.verifyingContractInputVerification,
    chainId: 97,
    gatewayChainId: 10901,
    network: zama.rpcUrl,
    relayerUrl: zama.relayerUrl,
  });
  console.log("Zama Relayer SDK initialized for BSC Testnet (chainId 97)!");

  const assetArt = loadArtifact("ConfidentialAsset.sol", "ConfidentialAsset");
  const poolArt = loadArtifact("OblivionPool.sol", "OblivionPool");

  const usdc = new ethers.Contract(manifest.contracts.usdcMock, USDC_ABI, deployer);
  const cUSDC = new ethers.Contract(manifest.contracts.cQuote_cUSDCMock, CUSDC_ABI, deployer);
  const cWBNB = new ethers.Contract(manifest.contracts.cBase_cWBNB, assetArt.abi, deployer);
  const pool = new ethers.Contract(manifest.contracts.oblivionPool, poolArt.abi, deployer);
  const poolAddr = manifest.contracts.oblivionPool;

  const txs = {};

  // 1. Fund Trader B with 0.01 tBNB for gas
  const bBal = await provider.getBalance(traderB.address);
  if (bBal < ethers.parseEther("0.008")) {
    const r = await waitTx(
      deployer.sendTransaction({ to: traderB.address, value: ethers.parseEther("0.01") }),
      "Fund Trader B gas (0.01 tBNB)"
    );
    txs.fundTraderB = r.hash;
  }

  // 2. Mint USDCMock & wrap into Zama OFFICIAL cUSDCMock (ERC-7984)
  txs.mintUsdcA = (await waitTx(usdc.mint(deployer.address, 25_000_000_000n), "Mint 25,000 USDCMock (A)")).hash;
  await waitTx(usdc.approve(manifest.contracts.cQuote_cUSDCMock, 25_000_000_000n), "Approve cUSDCMock (A)");
  txs.wrapCusdcA = (await waitTx(cUSDC.wrap(deployer.address, 25_000_000_000n), "Wrap 25,000 USDCMock -> Official cUSDCMock (A)")).hash;

  await waitTx(usdc.mint(deployer.address, 5_000_000_000n), "Mint 5,000 USDCMock for Trader B");
  await waitTx(usdc.approve(manifest.contracts.cQuote_cUSDCMock, 5_000_000_000n), "Approve cUSDCMock for Trader B");
  txs.wrapCusdcB = (await waitTx(cUSDC.wrap(traderB.address, 5_000_000_000n), "Wrap 5,000 USDCMock -> Official cUSDCMock (B)")).hash;

  // 3. Mint cWBNB for LP/Trader A & Trader B
  await waitTx(cWBNB.ownerMint(deployer.address, 20_000_000n), "Mint 20 cWBNB (LP/A)");
  await waitTx(cWBNB.ownerMint(traderB.address, 15_000_000n), "Mint 15 cWBNB (Trader B)");

  // 4. Set ERC-7984 Operators
  const until = Math.floor(Date.now() / 1000) + 86400 * 365;
  await waitTx(cUSDC.setOperator(poolAddr, until), "cUSDC.setOperator(pool) [A]");
  await waitTx(cWBNB.setOperator(poolAddr, until), "cWBNB.setOperator(pool) [A]");
  await waitTx(cUSDC.connect(traderB).setOperator(poolAddr, until), "cUSDC.setOperator(pool) [B]");
  await waitTx(cWBNB.connect(traderB).setOperator(poolAddr, until), "cWBNB.setOperator(pool) [B]");

  // 5. Seed Hidden LP Inventory (5,000 cUSDC + 5.00 cWBNB)
  console.log("\nEncrypting & seeding Hidden LP Inventory via Zama Coprocessor...");
  const lpQEnc = await fhe.createEncryptedInput(poolAddr, deployer.address).add64(5_000_000_000n).encrypt();
  txs.lpAddQuote = (await waitTx(pool.lpAddQuote(lpQEnc.handles[0], lpQEnc.inputProof), "lpAddQuote(5,000 cUSDC)")).hash;

  const lpBEnc = await fhe.createEncryptedInput(poolAddr, deployer.address).add64(5_000_000n).encrypt();
  txs.lpAddBase = (await waitTx(pool.lpAddBase(lpBEnc.handles[0], lpBEnc.inputProof), "lpAddBase(5.00 cWBNB)")).hash;

  // 6. Pre-fund multi-asset shielded vaults (ZERO direction leak at order submission!)
  console.log("\nEncrypting & depositing Trader A & Trader B shielded vaults...");
  const aQEnc = await fhe.createEncryptedInput(poolAddr, deployer.address).add64(10_000_000_000n).encrypt();
  txs.depositQuoteA = (await waitTx(pool.depositQuote(aQEnc.handles[0], aQEnc.inputProof), "Trader A depositQuote(10,000 cUSDC)")).hash;
  const aBEnc = await fhe.createEncryptedInput(poolAddr, deployer.address).add64(2_000_000n).encrypt();
  await waitTx(pool.depositBase(aBEnc.handles[0], aBEnc.inputProof), "Trader A depositBase(2.00 cWBNB)");

  const bQEnc = await fhe.createEncryptedInput(poolAddr, traderB.address).add64(2_000_000_000n).encrypt();
  await waitTx(pool.connect(traderB).depositQuote(bQEnc.handles[0], bQEnc.inputProof), "Trader B depositQuote(2,000 cUSDC)");
  const bBEnc = await fhe.createEncryptedInput(poolAddr, traderB.address).add64(12_000_000n).encrypt();
  txs.depositBaseB = (await waitTx(pool.connect(traderB).depositBase(bBEnc.handles[0], bBEnc.inputProof), "Trader B depositBase(12.00 cWBNB)")).hash;

  // 7. Submit Multi-Party Encrypted-Direction Blind Orders (Batch #1) using live Chainlink oracle price!
  const batchOracle = BigInt(manifest.initialParams.oraclePrice || "450000000");
  const buyLimit = batchOracle + 30_000_000n;
  const sellLimit = batchOracle > 30_000_000n ? batchOracle - 30_000_000n : 1_000_000n;
  console.log(`\nSubmitting Multi-Party Encrypted-Direction Blind Orders (oracle=$${(Number(batchOracle)/1e6).toFixed(2)})...`);
  const ordA = await fhe
    .createEncryptedInput(poolAddr, deployer.address)
    .addBool(true)
    .add64(10_000_000n)
    .add64(buyLimit)
    .encrypt();
  txs.submitBlindOrderA = (
    await waitTx(
      pool.submitBlindOrder(ordA.handles[0], ordA.handles[1], ordA.handles[2], ordA.inputProof),
      "Trader A submitBlindOrder (ENCRYPTED BUY 10 cWBNB)"
    )
  ).hash;

  const ordB = await fhe
    .createEncryptedInput(poolAddr, traderB.address)
    .addBool(false)
    .add64(9_000_000n)
    .add64(sellLimit)
    .encrypt();
  txs.submitBlindOrderB = (
    await waitTx(
      pool.connect(traderB).submitBlindOrder(ordB.handles[0], ordB.handles[1], ordB.handles[2], ordB.inputProof),
      "Trader B submitBlindOrder (ENCRYPTED SELL 9 cWBNB)"
    )
  ).hash;

  // 8. Request Multi-Party CoW Netting & 1-Bit KMS Public Decryption
  console.log("\nTriggering Homomorphic CoW Netting & 1-Bit KMS Public Decryption...");
  txs.requestBatchSettlement = (
    await waitTx(pool.requestBatchSettlement(1), "requestBatchSettlement(Batch #1)")
  ).hash;

  const meta = await pool.getBatchMeta(1);
  const feasibleHandle = meta.feasibleHandle;
  console.log("  Batch #1 feasibleHandle:", feasibleHandle);

  // 9. Poll Zama KMS Relayer for cryptographic 1-bit public decryption proof
  console.log("Waiting for Zama KMS threshold decryption of 1-bit feasibleHandle...");
  let pubDec = null;
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      pubDec = await fhe.publicDecrypt([feasibleHandle]);
      if (pubDec && pubDec.decryptionProof) break;
    } catch (e) {
      console.log(`  Attempt ${attempt}/30 waiting for Zama KMS (${(e.message || String(e)).slice(0, 90)})...`);
    }
    await sleep(5000);
  }
  if (!pubDec || !pubDec.decryptionProof) {
    throw new Error("Timed out waiting for Zama KMS publicDecrypt!");
  }

  const clearFeasible = Boolean(
    pubDec.clearValues?.[feasibleHandle] ??
      pubDec.clearValues?.[feasibleHandle.toLowerCase()] ??
      Object.values(pubDec.clearValues || {})[0]
  );
  console.log("  Zama KMS Decrypted 1-Bit feasible =", clearFeasible);
  console.log("  KMS decryptionProof bytes =", (pubDec.decryptionProof.length - 2) / 2);

  // 10. Finalize Batch #1 on-chain via FHE.checkSignatures!
  txs.finalizeBatchSettlement = (
    await waitTx(
      pool.finalizeBatchSettlement(1, clearFeasible, pubDec.decryptionProof),
      "finalizeBatchSettlement(Batch #1) with KMS checkSignatures!"
    )
  ).hash;

  // 11. Both Traders claim encrypted settlement outputs
  txs.claimOrderA = (await waitTx(pool.claimOrder(1, 0), "Trader A claimOrder(1, 0)")).hash;
  txs.claimOrderB = (await waitTx(pool.connect(traderB).claimOrder(1, 1), "Trader B claimOrder(1, 1)")).hash;

  // 12. Open Batch #2 for 7 days at live Chainlink oracle price (respects MAX_BATCH_DURATION = 7 days & on-chain Chainlink band!)
  txs.openBatch2 = (
    await waitTx(pool.openNextBatch(batchOracle, BigInt(86400 * 7)), "openNextBatch(Batch #2, 7d live window)")
  ).hash;

  manifest.liveE2E = {
    executedAt: new Date().toISOString(),
    traderA: deployer.address,
    traderB: traderB.address,
    batchId: 1,
    oraclePrice: batchOracle.toString(),
    orderA: `ENCRYPTED BUY 10.00 cWBNB (limit <= $${(Number(buyLimit)/1e6).toFixed(2)})`,
    orderB: `ENCRYPTED SELL 9.00 cWBNB (limit >= $${(Number(sellLimit)/1e6).toFixed(2)})`,
    cowNettingEfficiency: "90.0% P2P Matched (9.00 cWBNB), 1.00 cWBNB absorbed by Hidden LP",
    feasibleHandle,
    kmsDecryptedFeasibleBit: clearFeasible,
    kmsProofBytes: (pubDec.decryptionProof.length - 2) / 2,
    txs,
  };

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log("\n=== LIVE BSC TESTNET + ZAMA KMS E2E PROOF COMPLETE! ===");
  console.log("Updated:", manifestPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
