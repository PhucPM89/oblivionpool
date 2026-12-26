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

  console.log("=== OblivionPool v5.0 — Live BSC Testnet + Zama KMS E2E Proof ===");
  console.log("Deployer / LP / Trader A:", deployer.address);
  console.log("Trader B / AI-Agent:     ", traderB.address);
  console.log("OblivionPool v5.0:       ", manifest.contracts.oblivionPool);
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

  // 1. Fund Trader B / AI Agent with 0.004 tBNB for gas
  const bBal = await provider.getBalance(traderB.address);
  if (bBal < ethers.parseEther("0.0035")) {
    const r = await waitTx(
      deployer.sendTransaction({ to: traderB.address, value: ethers.parseEther("0.004") }),
      "Fund Trader B / AI Agent gas (0.004 tBNB)"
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

  // 7. v5.0 Encrypted AI-Agent Spend-Cap Delegation (Treasury = Trader A, Agent = Trader B)
  // Cap = 1,000 cUSDC / 1.00 cWBNB per batch -> prompt-injected 10 cWBNB order silently clamps to 0!
  console.log("\nConfiguring v5.0 Encrypted AI-Agent Spend Cap...");
  const capUntil = Math.floor(Date.now() / 1000) + 3600;
  const capEnc = await fhe
    .createEncryptedInput(poolAddr, deployer.address)
    .add64(1_000_000_000n)
    .add64(1_000_000n)
    .encrypt();
  txs.setAgentCap = (
    await waitTx(
      pool.setAgentEncryptedCap(traderB.address, capEnc.handles[0], capEnc.handles[1], capUntil, capEnc.inputProof),
      "setAgentEncryptedCap(Agent=TraderB, cap=1,000 cUSDC / 1 cWBNB)"
    )
  ).hash;

  // 8. Submit Multi-Party Encrypted-Direction Blind Orders (Batch #1) + Prompt-Injected Over-Cap Agent Order!
  const ticks = await pool.getBatchTickPrices(1);
  const batchOracle = BigInt(manifest.initialParams.oraclePrice || "462000000");
  const buyLimit = BigInt(ticks[4]); // Willing to buy up to highest tick p_4 -> gets uniform price improvement!
  const sellLimit = BigInt(ticks[0]); // Willing to sell down to lowest tick p_0
  console.log(`\nSubmitting v5.0 Blind Orders on 5-tick grid [${ticks.map((t) => "$" + (Number(t) / 1e6).toFixed(0)).join(", ")}]...`);

  const ordA = await fhe
    .createEncryptedInput(poolAddr, deployer.address)
    .addBool(true)
    .add64(10_000_000n)
    .add64(buyLimit)
    .encrypt();
  const rcptA = await waitTx(
    pool.submitBlindOrder(ordA.handles[0], ordA.handles[1], ordA.handles[2], ordA.inputProof),
    "Trader A submitBlindOrder (ENCRYPTED BUY 10 cWBNB)"
  );
  txs.submitBlindOrderA = rcptA.hash;

  const ordB = await fhe
    .createEncryptedInput(poolAddr, traderB.address)
    .addBool(false)
    .add64(9_000_000n)
    .add64(sellLimit)
    .encrypt();
  const rcptB = await waitTx(
    pool.connect(traderB).submitBlindOrder(ordB.handles[0], ordB.handles[1], ordB.handles[2], ordB.inputProof),
    "Trader B submitBlindOrder (ENCRYPTED SELL 9 cWBNB)"
  );
  txs.submitBlindOrderB = rcptB.hash;

  // Prompt-injected AI-Agent attempts 10 cWBNB Buy for Treasury (> 1,000 cUSDC encrypted cap) -> silently clamped to 0!
  const ordAgentAttack = await fhe
    .createEncryptedInput(poolAddr, traderB.address)
    .addBool(true)
    .add64(10_000_000n)
    .add64(buyLimit)
    .encrypt();
  const rcptAgent = await waitTx(
    pool
      .connect(traderB)
      .submitBlindOrderFor(
        deployer.address,
        ordAgentAttack.handles[0],
        ordAgentAttack.handles[1],
        ordAgentAttack.handles[2],
        ordAgentAttack.inputProof
      ),
    "AI-Agent submitBlindOrderFor(Treasury, OVER-CAP 10 cWBNB -> SILENTLY CLAMPED TO 0)"
  );
  txs.submitAgentOverCapClamped = rcptAgent.hash;
  console.log(
    `  [SIDE-CHANNEL AUDIT] Gas used: Buy=${rcptA.gasUsed} | Sell=${rcptB.gasUsed} | AgentClamped=${rcptAgent.gasUsed} | Logs=${rcptA.logs.length}/${rcptB.logs.length}/${rcptAgent.logs.length}`
  );

  // 9. Request O(5) Homomorphic Uniform Clearing Price + Avellaneda-Stoikov Skew + 6-Bit Packed KMS Outcome
  console.log("\nTriggering O(5) Homomorphic Uniform Clearing + 6-Bit KMS Public Decryption...");
  txs.requestBatchSettlement = (
    await waitTx(pool.requestBatchSettlement(1), "requestBatchSettlement(Batch #1)")
  ).hash;

  const meta = await pool.getBatchMeta(1);
  const outcomeHandle = meta.outcomeHandle;
  console.log("  Batch #1 packed 6-bit outcomeHandle:", outcomeHandle);

  // 10. Poll Zama KMS Relayer for cryptographic 6-bit public decryption proof
  console.log("Waiting for Zama KMS threshold decryption of packed 6-bit outcomeHandle...");
  let pubDec = null;
  for (let attempt = 1; attempt <= 36; attempt++) {
    try {
      pubDec = await fhe.publicDecrypt([outcomeHandle]);
      if (pubDec && pubDec.decryptionProof) break;
    } catch (e) {
      console.log(`  Attempt ${attempt}/36 waiting for Zama KMS (${(e.message || String(e)).slice(0, 90)})...`);
    }
    await sleep(5000);
  }
  if (!pubDec || !pubDec.decryptionProof) {
    throw new Error("Timed out waiting for Zama KMS publicDecrypt!");
  }

  const rawVal =
    pubDec.clearValues?.[outcomeHandle] ??
    pubDec.clearValues?.[outcomeHandle.toLowerCase()] ??
    Object.values(pubDec.clearValues || {})[0];
  const packedOutcome = Number(rawVal);
  const clearingTick = packedOutcome >> 3;
  const heavyScaleQuart = packedOutcome & 7;
  console.log(
    `  Zama KMS Decrypted packedOutcome=${packedOutcome} -> clearingTick=${clearingTick} ($${(Number(ticks[clearingTick]) / 1e6).toFixed(2)}), heavyScaleQuart=${heavyScaleQuart}/4 (${heavyScaleQuart * 25}%)`
  );
  console.log("  KMS decryptionProof bytes =", (pubDec.decryptionProof.length - 2) / 2);

  // 11. Finalize Batch #1 on-chain via FHE.checkSignatures!
  txs.finalizeBatchSettlement = (
    await waitTx(
      pool.finalizeBatchSettlement(1, packedOutcome, pubDec.decryptionProof),
      "finalizeBatchSettlement(Batch #1) with Zama KMS FHE.checkSignatures!"
    )
  ).hash;

  // 12. v7.0 Zero-Address-Graph Stealth Claim (Order #0 -> brand-new 0-nonce fresh wallet!) + Standard Claims
  const freshStealthRecipient = ethers.Wallet.createRandom().address;
  const stealthSecret = ethers.hexlify(ethers.randomBytes(32));
  const stealthCommitment = ethers.keccak256(
    ethers.solidityPacked(["bytes32", "address"], [stealthSecret, freshStealthRecipient])
  );
  txs.armStealthClaimA = (
    await waitTx(
      pool.setOrderStealthCommitment(1, 0, stealthCommitment),
      `v7.0 setOrderStealthCommitment(1, 0) -> fresh 0-nonce wallet ${freshStealthRecipient.slice(0, 10)}...`
    )
  ).hash;
  txs.claimOrderAStealth = (
    await waitTx(
      pool.connect(traderB).claimOrderStealth(1, 0, stealthSecret, freshStealthRecipient),
      `v7.0 claimOrderStealth(1, 0) relayed by Trader B -> credited into 0-nonce ${freshStealthRecipient.slice(0, 10)}...`
    )
  ).hash;
  txs.claimOrderB = (await waitTx(pool.connect(traderB).claimOrder(1, 1), "Trader B claimOrder(1, 1)")).hash;
  txs.claimOrderAgentClamped = (await waitTx(pool.claimOrder(1, 2), "Treasury claimOrder(1, 2) [Clamped-0 Agent Order]")).hash;

  // 13. v5.0 PERMISSIONLESS Chainlink Batch Rollover by non-owner Trader B!
  txs.openBatch2Permissionless = (
    await waitTx(
      pool.connect(traderB).openNextBatch(0n, BigInt(86400 * 7)),
      "PERMISSIONLESS non-owner openNextBatch(0, 7d) derived live from Chainlink BNB/USD!"
    )
  ).hash;

  manifest.liveE2E = {
    executedAt: new Date().toISOString(),
    traderA: deployer.address,
    traderB: traderB.address,
    stealthRecipient0Nonce: freshStealthRecipient,
    stealthCommitment,
    batchId: 1,
    oraclePrice: batchOracle.toString(),
    clearingTick,
    clearingPrice: ticks[clearingTick].toString(),
    heavyScaleQuart,
    orderA: `ENCRYPTED BUY 10.00 cWBNB (limit <= $${(Number(buyLimit) / 1e6).toFixed(2)})`,
    orderB: `ENCRYPTED SELL 9.00 cWBNB (limit >= $${(Number(sellLimit) / 1e6).toFixed(2)})`,
    agentAttackOrder: "PROMPT-INJECTED AI AGENT BUY 10.00 cWBNB (> 1,000 cUSDC encrypted cap) -> SILENTLY CLAMPED TO 0",
    gasInvariance: {
      buyGas: rcptA.gasUsed.toString(),
      sellGas: rcptB.gasUsed.toString(),
      agentClampedGas: rcptAgent.gasUsed.toString(),
      buyLogCount: rcptA.logs.length,
      sellLogCount: rcptB.logs.length,
      agentClampedLogCount: rcptAgent.logs.length,
    },
    outcomeHandle,
    kmsDecryptedPackedOutcome: packedOutcome,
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
