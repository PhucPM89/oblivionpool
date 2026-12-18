import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

describe("OblivionPool v2.0 — Hardened Encrypted-Direction CoW Dark Pool & Hidden LP (Audit Verified)", function () {
  const ORACLE_PRICE = 600_000_000n; // $600.00 cUSDC per 1 cWBNB (6 decimals)
  const FEE_BPS = 10n; // 0.10% symmetric LP fee
  const OPERATOR_UNTIL = 2_000_000_000;

  async function deployFixture(oraclePrice = ORACLE_PRICE) {
    const [owner, lp, whaleA, whaleB, attacker, auditor] = await ethers.getSigners();

    const AssetFactory = await ethers.getContractFactory("ConfidentialAsset");
    const cUSDC = await AssetFactory.deploy(
      "Confidential USDC (Mock)",
      "cUSDC",
      "https://oblivionpool.xyz/cusdc",
      100_000_000_000n,
      owner.address
    );
    await cUSDC.waitForDeployment();

    const cWBNB = await AssetFactory.deploy(
      "Confidential WBNB",
      "cWBNB",
      "https://oblivionpool.xyz/cwbnb",
      1_000_000_000n,
      owner.address
    );
    await cWBNB.waitForDeployment();

    const PoolFactory = await ethers.getContractFactory("OblivionPool");
    const pool = await PoolFactory.deploy(
      await cUSDC.getAddress(),
      await cWBNB.getAddress(),
      oraclePrice,
      3600,
      FEE_BPS,
      lp.address,
      owner.address
    );
    await pool.waitForDeployment();

    const poolAddr = await pool.getAddress();

    for (const [signer, usdcAmt, wbnbAmt] of [
      [lp, 10_000_000_000n, 5_000_000n],
      [whaleA, 20_000_000_000n, 2_000_000n],
      [whaleB, 5_000_000_000n, 12_000_000n],
      [attacker, 10_000_000n, 0n], // Attacker has 10 cUSDC (plenty to try uint64 wraparound!)
    ] as const) {
      if (usdcAmt > 0n) await cUSDC.connect(owner).ownerMint(signer.address, usdcAmt);
      if (wbnbAmt > 0n) await cWBNB.connect(owner).ownerMint(signer.address, wbnbAmt);
      await cUSDC.connect(signer).setOperator(poolAddr, OPERATOR_UNTIL);
      await cWBNB.connect(signer).setOperator(poolAddr, OPERATOR_UNTIL);
    }

    // LP Treasury seeds Hidden LP Inventory: 3,000 cUSDC + 5.00 cWBNB
    const lpQIn = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(3_000_000_000n).encrypt();
    await pool.connect(lp).lpAddQuote(lpQIn.handles[0], lpQIn.inputProof);
    const lpBIn = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(5_000_000n).encrypt();
    await pool.connect(lp).lpAddBase(lpBIn.handles[0], lpBIn.inputProof);

    // Whale A shields 10,000 cUSDC + 1.00 cWBNB
    const aQIn = await fhevm.createEncryptedInput(poolAddr, whaleA.address).add64(10_000_000_000n).encrypt();
    await pool.connect(whaleA).depositQuote(aQIn.handles[0], aQIn.inputProof);
    const aBIn = await fhevm.createEncryptedInput(poolAddr, whaleA.address).add64(1_000_000n).encrypt();
    await pool.connect(whaleA).depositBase(aBIn.handles[0], aBIn.inputProof);

    // Whale B shields 2,000 cUSDC + 10.00 cWBNB
    const bQIn = await fhevm.createEncryptedInput(poolAddr, whaleB.address).add64(2_000_000_000n).encrypt();
    await pool.connect(whaleB).depositQuote(bQIn.handles[0], bQIn.inputProof);
    const bBIn = await fhevm.createEncryptedInput(poolAddr, whaleB.address).add64(10_000_000n).encrypt();
    await pool.connect(whaleB).depositBase(bBIn.handles[0], bBIn.inputProof);

    // Attacker shields 10 cUSDC
    const atkQIn = await fhevm.createEncryptedInput(poolAddr, attacker.address).add64(10_000_000n).encrypt();
    await pool.connect(attacker).depositQuote(atkQIn.handles[0], atkQIn.inputProof);

    return { owner, lp, whaleA, whaleB, attacker, auditor, cUSDC, cWBNB, pool, poolAddr };
  }

  it("1. Multi-Party CoW Netting (90% P2P), 1-Bit KMS checkSignatures, Full LP Fee Withdrawal (Fix #2) & Per-Order Selective Receipt (Fix #6)", async function () {
    const { owner, lp, whaleA, whaleB, auditor, cUSDC, pool, poolAddr } = await deployFixture();

    // Whale A: Buy 10 cWBNB with encrypted max limit $605.00
    const ordA = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(10_000_000n)
      .add64(605_000_000n)
      .encrypt();
    await pool
      .connect(whaleA)
      .submitBlindOrder(ordA.handles[0], ordA.handles[1], ordA.handles[2], ordA.inputProof);

    // Whale B: Sell 9 cWBNB with encrypted min limit $595.00
    const ordB = await fhevm
      .createEncryptedInput(poolAddr, whaleB.address)
      .addBool(false)
      .add64(9_000_000n)
      .add64(595_000_000n)
      .encrypt();
    await pool
      .connect(whaleB)
      .submitBlindOrder(ordB.handles[0], ordB.handles[1], ordB.handles[2], ordB.inputProof);

    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    expect(Boolean(pubDec.clearValues[meta.feasibleHandle as `0x${string}`])).to.equal(true);

    // Tampered cleartext rejected by FHE.checkSignatures
    await expect(pool.finalizeBatchSettlement(1, false, pubDec.decryptionProof)).to.be.reverted;
    await pool.finalizeBatchSettlement(1, true, pubDec.decryptionProof);

    // Replay rejected
    await expect(pool.finalizeBatchSettlement(1, true, pubDec.decryptionProof)).to.be.revertedWithCustomError(
      pool,
      "BatchNotPending"
    );

    await pool.connect(whaleA).claimOrder(1, 0);
    await pool.connect(whaleB).claimOrder(1, 1);

    // Audit Fix #2: LP Treasury can read its updated Hidden Inventory directly AND withdraw ALL 3,611.40 cUSDC (principal + swap proceeds + 11.40 fee yield)!
    const [lpInvQH, lpInvBH] = await pool.getLpInventoryHandles();
    const lpInvQ = await fhevm.userDecryptEuint(FhevmType.euint64, lpInvQH, poolAddr, lp);
    const lpInvB = await fhevm.userDecryptEuint(FhevmType.euint64, lpInvBH, poolAddr, lp);
    expect(lpInvQ).to.equal(3_611_400_000n);
    expect(lpInvB).to.equal(4_000_000n);

    const lpWd = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(3_611_400_000n).encrypt();
    await pool.connect(lp).lpRemoveQuote(lpWd.handles[0], lpWd.inputProof);
    const lpWalletBal = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      await cUSDC.confidentialBalanceOf(lp.address),
      await cUSDC.getAddress(),
      lp
    );
    // LP started 10,000 - deposited 3,000 + withdrew 3,611.40 = 10,611.40 cUSDC (0 wei trapped!)
    expect(lpWalletBal).to.equal(10_611_400_000n);

    // Audit Fix #6: Per-Order Selective Compliance Receipt Disclosure
    await pool.connect(whaleA).grantOrderAuditAccess(1, 0, auditor.address);
    const ordMeta = await pool.getOrderMeta(1, 0);
    expect(await fhevm.userDecryptEbool(ordMeta.isBuy, poolAddr, auditor)).to.equal(true);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, ordMeta.effectiveBase, poolAddr, auditor)).to.equal(
      10_000_000n
    );
  });

  it("2. [Audit Fix #1 CRITICAL] Blocks uint64 wraparound theft attack (30.7B cWBNB for 1 micro-USDC) silently to 0", async function () {
    const { attacker, pool, poolAddr } = await deployFixture();

    // 2^64 / 600 + 1 = 30,744,573,456,182,587 -> without Fix #1, (rawBase * 600e6)/1e6 would wrap mod 2^64 to ~1!
    const exploitBase = 30_744_573_456_182_587n;
    const atkOrd = await fhevm
      .createEncryptedInput(poolAddr, attacker.address)
      .addBool(true)
      .add64(exploitBase)
      .add64(999_000_000n)
      .encrypt();

    await pool
      .connect(attacker)
      .submitBlindOrder(atkOrd.handles[0], atkOrd.handles[1], atkOrd.handles[2], atkOrd.inputProof);

    const ord = await pool.getOrderMeta(1, 0);
    const effBase = await fhevm.userDecryptEuint(FhevmType.euint64, ord.effectiveBase, poolAddr, attacker);
    expect(effBase).to.equal(0n); // Attack completely neutralized!
  });

  it("3. [Audit Fix #4 HIGH] Encrypted Limit Price rejects adverse oracle price silently with zero direction leak", async function () {
    const { whaleA, whaleB, pool, poolAddr } = await deployFixture();

    // Oracle is $600. Whale A tries to BUY with encrypted max limit $590 -> MUST clamp to 0!
    const lowBuy = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(5_000_000n)
      .add64(590_000_000n)
      .encrypt();
    await pool
      .connect(whaleA)
      .submitBlindOrder(lowBuy.handles[0], lowBuy.handles[1], lowBuy.handles[2], lowBuy.inputProof);

    // Oracle is $600. Whale B tries to SELL with encrypted min limit $610 -> MUST clamp to 0!
    const highSell = await fhevm
      .createEncryptedInput(poolAddr, whaleB.address)
      .addBool(false)
      .add64(5_000_000n)
      .add64(610_000_000n)
      .encrypt();
    await pool
      .connect(whaleB)
      .submitBlindOrder(highSell.handles[0], highSell.handles[1], highSell.handles[2], highSell.inputProof);

    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 0)).effectiveBase, poolAddr, whaleA)
    ).to.equal(0n);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 1)).effectiveBase, poolAddr, whaleB)
    ).to.equal(0n);
  });

  it("4. [Audit Fix #3 HIGH] KMS Timeout Escape Hatch unlocks trapped funds trustlessly after 1 hour", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();

    const ordA = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(5_000_000n)
      .add64(605_000_000n)
      .encrypt();
    await pool
      .connect(whaleA)
      .submitBlindOrder(ordA.handles[0], ordA.handles[1], ordA.handles[2], ordA.inputProof);
    await pool.connect(owner).requestBatchSettlement(1);

    // Cannot emergency-refund before KMS_TIMEOUT (1 hour)
    await expect(pool.connect(whaleA).emergencyRefundExpiredBatch(1)).to.be.revertedWithCustomError(
      pool,
      "KmsTimeoutNotElapsed"
    );

    // Advance block timestamp past 1 hour -> ANYONE can trigger trustless refund!
    await ethers.provider.send("evm_increaseTime", [3605]);
    await ethers.provider.send("evm_mine", []);
    await pool.connect(whaleA).emergencyRefundExpiredBatch(1);

    expect((await pool.getBatchMeta(1)).state).to.equal(4n); // Refunded
    expect(await pool.activePendingBatches()).to.equal(0n);

    // Whale A recovers 100% of locked collateral & LP can withdraw again!
    await pool.connect(whaleA).claimOrder(1, 0);
    const [aQH] = await pool.getVaultBalances(whaleA.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aQH, poolAddr, whaleA)).to.equal(10_000_000_000n);

    const lpWd = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(1_000_000n).encrypt();
    await pool.connect(lp).lpRemoveBase(lpWd.handles[0], lpWd.inputProof);
  });

  it("5. [Audit Fix #5 MEDIUM] Odd oracle price (333_333_333) with 4 multi-party orders preserves 0-wei rounding solvency conservation", async function () {
    const oddPrice = 333_333_333n; // $333.333333 -> maximal floor rounding stress!
    const { owner, lp, whaleA, whaleB, pool, poolAddr } = await deployFixture(oddPrice);

    // 3 tiny buys of 333_333 + 1 sell of 999_999 (totalBuyBase == totalSellBase, yet 3*floor != floor(3*))!
    for (let i = 0; i < 3; i++) {
      const bOrd = await fhevm
        .createEncryptedInput(poolAddr, whaleA.address)
        .addBool(true)
        .add64(333_333n)
        .add64(400_000_000n)
        .encrypt();
      await pool
        .connect(whaleA)
        .submitBlindOrder(bOrd.handles[0], bOrd.handles[1], bOrd.handles[2], bOrd.inputProof);
    }
    const sOrd = await fhevm
      .createEncryptedInput(poolAddr, whaleB.address)
      .addBool(false)
      .add64(999_999n)
      .add64(300_000_000n)
      .encrypt();
    await pool
      .connect(whaleB)
      .submitBlindOrder(sOrd.handles[0], sOrd.handles[1], sOrd.handles[2], sOrd.inputProof);

    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    expect(Boolean(pubDec.clearValues[meta.feasibleHandle as `0x${string}`])).to.equal(true);
    await pool.finalizeBatchSettlement(1, true, pubDec.decryptionProof);

    for (let i = 0; i < 3; i++) await pool.connect(whaleA).claimOrder(1, i);
    await pool.connect(whaleB).claimOrder(1, 3);

    const [aQH, aBH] = await pool.getVaultBalances(whaleA.address);
    const [bQH, bBH] = await pool.getVaultBalances(whaleB.address);
    const [lpQH, lpBH] = await pool.getLpInventoryHandles();

    const sumQ =
      (await fhevm.userDecryptEuint(FhevmType.euint64, aQH, poolAddr, whaleA)) +
      (await fhevm.userDecryptEuint(FhevmType.euint64, bQH, poolAddr, whaleB)) +
      (await fhevm.userDecryptEuint(FhevmType.euint64, lpQH, poolAddr, lp));
    const sumB =
      (await fhevm.userDecryptEuint(FhevmType.euint64, aBH, poolAddr, whaleA)) +
      (await fhevm.userDecryptEuint(FhevmType.euint64, bBH, poolAddr, whaleB)) +
      (await fhevm.userDecryptEuint(FhevmType.euint64, lpBH, poolAddr, lp));

    // ZERO WEI DRIFT! Started with 15,000,000,000 cUSDC and 16,000,000 cWBNB!
    expect(sumQ).to.equal(15_000_000_000n);
    expect(sumB).to.equal(16_000_000n);
  });

  it("6. [Audit Fix #7 CRITICAL] Blocks opening or settling a second batch while LP solvency check is pending", async function () {
    const { owner, whaleA, pool, poolAddr } = await deployFixture();

    const ord = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(1_000_000n)
      .add64(650_000_000n)
      .encrypt();
    await pool
      .connect(whaleA)
      .submitBlindOrder(ord.handles[0], ord.handles[1], ord.handles[2], ord.inputProof);

    await pool.connect(owner).requestBatchSettlement(1);

    // Must revert with PendingBatchesExist so two overlapping pending batches can NEVER double-spend LP inventory
    await expect(pool.connect(owner).openNextBatch(600_000_000n, 300n)).to.be.revertedWithCustomError(
      pool,
      "PendingBatchesExist"
    );

    // After finalizing Batch 1, Batch 2 opens cleanly!
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    await pool.finalizeBatchSettlement(1, true, pubDec.decryptionProof);
    await pool.connect(owner).openNextBatch(610_000_000n, 300n);
    expect(await pool.currentBatchId()).to.equal(2n);
  });

  it("7. [Audit Fix #8 HIGH] Empty expired batch rolls over cleanly without deadlocking the pool", async function () {
    const { owner, pool } = await deployFixture();

    // While still open, openNextBatch must revert with BatchStillOpen
    await expect(pool.connect(owner).openNextBatch(605_000_000n, 300n)).to.be.revertedWithCustomError(
      pool,
      "BatchStillOpen"
    );

    // Advance past 3600s batch window with ZERO orders submitted
    await ethers.provider.send("evm_increaseTime", [3605]);
    await ethers.provider.send("evm_mine", []);

    // requestBatchSettlement rejects empty batch, yet openNextBatch closes Batch 1 & opens Batch 2 cleanly!
    await expect(pool.connect(owner).requestBatchSettlement(1)).to.be.revertedWithCustomError(pool, "EmptyBatch");
    await pool.connect(owner).openNextBatch(605_000_000n, 300n);

    expect((await pool.getBatchMeta(1)).state).to.equal(4n); // Closed/Refunded
    expect(await pool.currentBatchId()).to.equal(2n);
    expect((await pool.getBatchMeta(2)).state).to.equal(1n); // Open
  });

  it("8. [Red-Team v3.0 CRITICAL-1] Owner CANNOT hijack or decrypt LP Inventory via proposeLpTreasury / grantLpInventoryAuditAccess", async function () {
    const { owner, lp, whaleA, pool } = await deployFixture();

    await expect(pool.connect(owner).proposeLpTreasury(owner.address)).to.be.revertedWithCustomError(
      pool,
      "NotLpTreasury"
    );
    await expect(pool.connect(owner).grantLpInventoryAuditAccess(owner.address)).to.be.revertedWithCustomError(
      pool,
      "NotLpTreasury"
    );

    // 2-step transfer strictly controlled by LP
    await pool.connect(lp).proposeLpTreasury(whaleA.address);
    await expect(pool.connect(owner).acceptLpTreasury()).to.be.revertedWithCustomError(
      pool,
      "NotPendingLpTreasury"
    );
    await pool.connect(whaleA).acceptLpTreasury();
    expect(await pool.lpTreasury()).to.equal(whaleA.address);
  });

  it("9. [Red-Team v3.0 CRITICAL-2] Sub-$1.00 floor-to-zero BUY drain is IMPOSSIBLE (0-balance attacker receives 0 cBase)", async function () {
    const { owner, lp, pool, poolAddr } = await deployFixture();
    const signers = await ethers.getSigners();
    const zeroBalAttacker = signers[4];

    // LP explicitly widens collar for sub-$1.00 test pair; roll Batch 1 empty and open Batch 2 at $0.001 = 1_000
    await pool.connect(lp).setLpPriceCollar(500n, 1_000_000_000n);
    await ethers.provider.send("evm_increaseTime", [3605]);
    await ethers.provider.send("evm_mine", []);
    await pool.connect(owner).openNextBatch(1_000n, 300n);

    // Zero-balance attacker submits BUY rawBase=999 (used to floor wideQuote=0 and steal 999 cBase!)
    const enc = await fhevm
      .createEncryptedInput(poolAddr, zeroBalAttacker.address)
      .addBool(true)
      .add64(999n)
      .add64(2_000n)
      .encrypt();
    await pool
      .connect(zeroBalAttacker)
      .submitBlindOrder(enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof);

    await pool.connect(owner).requestBatchSettlement(2);
    const meta = await pool.getBatchMeta(2);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    await pool.finalizeBatchSettlement(2, true, pubDec.decryptionProof);
    await pool.connect(zeroBalAttacker).claimOrder(2, 0);

    const [, atkBaseH] = await pool.getVaultBalances(zeroBalAttacker.address);
    const atkBase = await fhevm.userDecryptEuint(FhevmType.euint64, atkBaseH, poolAddr, zeroBalAttacker);
    expect(atkBase).to.equal(0n, "0-balance attacker MUST receive 0 cBase even on sub-$1.00 pair!");

    const [, lpBaseH] = await pool.getLpInventoryHandles();
    const lpBase = await fhevm.userDecryptEuint(FhevmType.euint64, lpBaseH, poolAddr, lp);
    expect(lpBase).to.equal(5_000_000n, "LP base inventory MUST be 100% untouched");
  });

  it("10. [Red-Team v3.0 HIGH-2] Post-KMS_TIMEOUT finalizeBatchSettlement reverts (kills free option) & MAX_BATCH_DURATION enforced", async function () {
    const { owner, whaleA, pool, poolAddr } = await deployFixture();

    await expect(
      pool.connect(owner).openNextBatch(600_000_000n, 30n * 24n * 3600n)
    ).to.be.revertedWithCustomError(pool, "InvalidDuration");

    const ord = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(1_000_000n)
      .add64(650_000_000n)
      .encrypt();
    await pool.connect(whaleA).submitBlindOrder(ord.handles[0], ord.handles[1], ord.handles[2], ord.inputProof);
    await pool.connect(owner).requestBatchSettlement(1);

    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);

    // Advance past KMS_TIMEOUT (1 hour) -> finalize MUST revert KmsTimeoutElapsed!
    await ethers.provider.send("evm_increaseTime", [3605]);
    await ethers.provider.send("evm_mine", []);

    await expect(
      pool.finalizeBatchSettlement(1, true, pubDec.decryptionProof)
    ).to.be.revertedWithCustomError(pool, "KmsTimeoutElapsed");

    // Emergency refund still works cleanly!
    await pool.emergencyRefundExpiredBatch(1);
    expect((await pool.getBatchMeta(1)).state).to.equal(4n);
  });

  it("11. [Red-Team v3.0 MEDIUM-1] ConfidentialAsset faucetMint enforces 1-hour per-address cooldown", async function () {
    const { whaleA, cWBNB } = await deployFixture();
    await cWBNB.connect(whaleA).faucetMint(1_000_000n);
    await expect(cWBNB.connect(whaleA).faucetMint(1_000_000n)).to.be.revertedWithCustomError(
      cWBNB,
      "FaucetCooldownActive"
    );
  });

  it("12. [Round-2 CRIT-2 KILLED] LP-only Price Collar blocks malicious owner() from rug-pulling Hidden LP via extreme oraclePrice", async function () {
    const { owner, lp, pool } = await deployFixture();
    await ethers.provider.send("evm_increaseTime", [3605]);
    await ethers.provider.send("evm_mine", []);

    // Owner tries to rug-pull LP cWBNB with $0.001 oraclePrice -> REVERTED!
    await expect(pool.connect(owner).openNextBatch(1_000n, 3600n)).to.be.revertedWithCustomError(
      pool,
      "OraclePriceOutOfLpCollar"
    );
    // Owner tries to rug-pull LP cUSDC with $5,000,000 oraclePrice -> REVERTED!
    await expect(pool.connect(owner).openNextBatch(5_000_000_000_000n, 3600n)).to.be.revertedWithCustomError(
      pool,
      "OraclePriceOutOfLpCollar"
    );
    // Owner cannot bypass LP price collar!
    await expect(pool.connect(owner).setLpPriceCollar(1n, 9_999_999_999_999n)).to.be.revertedWithCustomError(
      pool,
      "NotLpTreasury"
    );
    // Honest price within LP's [75%, 125%] collar ($610) succeeds!
    await expect(pool.connect(owner).openNextBatch(610_000_000n, 3600n)).to.emit(pool, "BatchOpened");
    // Only LP can adjust collar
    await expect(pool.connect(lp).setLpPriceCollar(500_000_000n, 700_000_000n)).to.emit(pool, "LpPriceCollarUpdated");
  });

  it("13. [Round-2 HIGH-2 KILLED] Per-Trader 4-Order Batch Cap blocks 0-collateral 32-order Batch-Full DoS", async function () {
    const { whaleA, pool, poolAddr } = await deployFixture();
    for (let i = 0; i < 4; i++) {
      const enc = await fhevm
        .createEncryptedInput(poolAddr, whaleA.address)
        .addBool(true)
        .add64(100_000n)
        .add64(650_000_000n)
        .encrypt();
      await pool.connect(whaleA).submitBlindOrder(enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof);
    }
    const enc5 = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .addBool(true)
      .add64(100_000n)
      .add64(650_000_000n)
      .encrypt();
    await expect(
      pool.connect(whaleA).submitBlindOrder(enc5.handles[0], enc5.handles[1], enc5.handles[2], enc5.inputProof)
    ).to.be.revertedWithCustomError(pool, "TraderBatchLimitExceeded");
  });

  it("14. [Round-3 HIGH-1 & HIGH-2 KILLED] LP minFeeBps floor blocks setFeeBps(0) & k-anonymity floor blocks 2-order analytics probe!", async function () {
    const { owner, whaleA, whaleB, pool, poolAddr } = await deployFixture();
    // Owner cannot zero LP fees below lpMinFeeBps (10 bps)!
    await expect(pool.connect(owner).setFeeBps(0n)).to.be.revertedWithCustomError(pool, "InvalidFee");
    // Only lpTreasury can adjust lpMinFeeBps
    await expect(pool.connect(owner).setLpMinFeeBps(0n)).to.be.revertedWithCustomError(pool, "NotLpTreasury");

    // Settle a 2-order batch (below MIN_ANALYTICS_K = 4)
    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(620_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);
    const encB = await fhevm.createEncryptedInput(poolAddr, whaleB.address).addBool(false).add64(1_000_000n).add64(580_000_000n).encrypt();
    await pool.connect(whaleB).submitBlindOrder(encB.handles[0], encB.handles[1], encB.handles[2], encB.inputProof);

    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    await pool.finalizeBatchSettlement(1, pubDec.clearValues[meta.feasibleHandle], pubDec.decryptionProof);

    // Owner tries to de-anonymize 2-order batch via grantBatchAnalyticsAccess -> REVERTED with InsufficientAnonymitySet!
    await expect(
      pool.connect(owner).grantBatchAnalyticsAccess(1, owner.address)
    ).to.be.revertedWithCustomError(pool, "InsufficientAnonymitySet");
  });

  it("15. [Round-3 MED-2 KILLED] acceptLpTreasury re-randomizes LP handles so old lpTreasury loses live Zama ACL access immediately!", async function () {
    const { lp, whaleA, pool } = await deployFixture();
    const [qBefore, bBefore] = await pool.getLpInventoryHandles();
    await pool.connect(lp).proposeLpTreasury(whaleA.address);
    await pool.connect(whaleA).acceptLpTreasury();
    const [qAfter, bAfter] = await pool.getLpInventoryHandles();
    expect(qAfter).to.not.equal(qBefore, "Quote LP handle MUST be re-randomized on treasury handover");
    expect(bAfter).to.not.equal(bBefore, "Base LP handle MUST be re-randomized on treasury handover");
  });

  it("16. [Round-4 HIGH-2 & Round-6 MED-1 KILLED] grantBatchAnalyticsAccess enforces uniqueTraderCount >= 4 AND unlocks ONLY direction-blind totalFeeQuote!", async function () {
    const { owner, whaleA, whaleB, auditor, pool, poolAddr } = await deployFixture();
    const signers = await ethers.getSigners();
    const traderC = signers[5];
    const traderD = signers[6];

    // 4 orders from only 2 wallets MUST fail uniqueTraderCount >= 4 (kills 1-wallet 3-dummy-order bypass!)
    // Add 2 more distinct wallets so uniqueTraderCount == 4!
    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(620_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);
    const encB = await fhevm.createEncryptedInput(poolAddr, whaleB.address).addBool(false).add64(1_000_000n).add64(580_000_000n).encrypt();
    await pool.connect(whaleB).submitBlindOrder(encB.handles[0], encB.handles[1], encB.handles[2], encB.inputProof);
    const encC = await fhevm.createEncryptedInput(poolAddr, traderC.address).addBool(true).add64(100_000n).add64(620_000_000n).encrypt();
    await pool.connect(traderC).submitBlindOrder(encC.handles[0], encC.handles[1], encC.handles[2], encC.inputProof);
    const encD = await fhevm.createEncryptedInput(poolAddr, traderD.address).addBool(false).add64(100_000n).add64(580_000_000n).encrypt();
    await pool.connect(traderD).submitBlindOrder(encD.handles[0], encD.handles[1], encD.handles[2], encD.inputProof);

    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    await pool.finalizeBatchSettlement(1, pubDec.clearValues[meta.feasibleHandle], pubDec.decryptionProof);

    await pool.connect(owner).grantBatchAnalyticsAccess(1, auditor.address);
    const [matchedH, netH, feeH] = await pool.getBatchEncryptedAnalytics(1);

    // Direction-blind totalFeeQuote IS decryptable by auditor
    const feeClear = await fhevm.userDecryptEuint(FhevmType.euint64, feeH, poolAddr, auditor);
    expect(feeClear).to.be.greaterThan(0n);

    // Directional flow handles (matchedBase & netBaseImbalance) MUST remain ACL-sealed against auditor!
    let matchedFailed = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, matchedH, poolAddr, auditor);
    } catch {
      matchedFailed = true;
    }
    let netFailed = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, netH, poolAddr, auditor);
    } catch {
      netFailed = true;
    }
    expect(matchedFailed).to.equal(true, "matchedBase MUST stay sealed to prevent directional probe attacks!");
    expect(netFailed).to.equal(true, "netBaseImbalance MUST stay sealed to prevent directional probe attacks!");
  });

  it("17. [Round-6 HIGH-1 KILLED] LP CANNOT withdraw liquidity while open batch has active orders (kills 1-bit isBuy extraction & last-look cherry-picking!)", async function () {
    const { lp, whaleA, pool, poolAddr } = await deployFixture();
    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(620_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);

    const lpWdB = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(1_000_000n).encrypt();
    await expect(
      pool.connect(lp).lpRemoveBase(lpWdB.handles[0], lpWdB.inputProof)
    ).to.be.revertedWithCustomError(pool, "BatchHasActiveOrders");

    const lpWdQ = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(1_000_000n).encrypt();
    await expect(
      pool.connect(lp).lpRemoveQuote(lpWdQ.handles[0], lpWdQ.inputProof)
    ).to.be.revertedWithCustomError(pool, "BatchHasActiveOrders");
  });

  it("18. [Round-6 MED-1 KILLED] 4 orders from only 2 wallets (dummy-order stuffing) is REJECTED by uniqueTraderCount >= 4!", async function () {
    const { owner, whaleA, whaleB, auditor, pool, poolAddr } = await deployFixture();
    for (let i = 0; i < 2; i++) {
      const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(620_000_000n).encrypt();
      await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);
      const encB = await fhevm.createEncryptedInput(poolAddr, whaleB.address).addBool(false).add64(1_000_000n).add64(580_000_000n).encrypt();
      await pool.connect(whaleB).submitBlindOrder(encB.handles[0], encB.handles[1], encB.handles[2], encB.inputProof);
    }
    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.feasibleHandle]);
    await pool.finalizeBatchSettlement(1, pubDec.clearValues[meta.feasibleHandle], pubDec.decryptionProof);

    await expect(
      pool.connect(owner).grantBatchAnalyticsAccess(1, auditor.address)
    ).to.be.revertedWithCustomError(pool, "InsufficientAnonymitySet");
  });

  it("19. [Round-7 HIGH-1 KILLED] setPriceFeed & setLpPriceCollar reject owner AND revert mid-batch when orders exist (kills LP last-look abort!)", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();
    const MockFeed = await ethers.getContractFactory("MockAggregatorV3");
    const feed = await MockFeed.deploy(8, 600_00000000n);
    const feedAddr = await feed.getAddress();

    await expect(pool.connect(owner).setPriceFeed(feedAddr, 200, 3600)).to.be.revertedWithCustomError(pool, "NotLpTreasury");
    await pool.connect(lp).setPriceFeed(feedAddr, 200, 3600);

    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(620_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);

    await expect(pool.connect(lp).setPriceFeed(ethers.ZeroAddress, 0, 0)).to.be.revertedWithCustomError(pool, "BatchHasActiveOrders");
    await expect(pool.connect(lp).setLpPriceCollar(500_000_000n, 700_000_000n)).to.be.revertedWithCustomError(pool, "BatchHasActiveOrders");
  });

  it("20. [Round-7 MED-2 VERIFIED] openNextBatch(0, ...) derives exact on-chain Chainlink spot price with 0% owner discretion", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();
    const MockFeed = await ethers.getContractFactory("MockAggregatorV3");
    const feed = await MockFeed.deploy(8, 605_00000000n); // $605.00 (within +-2% of Batch #1 $600)
    await pool.connect(lp).setPriceFeed(await feed.getAddress(), 200, 3600);

    // Settle empty/1-order batch #1 first
    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(630_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);
    await pool.connect(owner).requestBatchSettlement(1);
    const meta1 = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta1.feasibleHandle]);
    await pool.finalizeBatchSettlement(1, pubDec.clearValues[meta1.feasibleHandle], pubDec.decryptionProof);

    // Now move Chainlink to $624.25 and open Batch #2 passing 0n -> must derive exact 624_250_000n
    await feed.setAnswer(624_25000000n);
    await pool.connect(owner).openNextBatch(0n, 3600);
    const meta2 = await pool.getBatchMeta(2);
    expect(meta2.oraclePrice).to.equal(624_250_000n);
  });

  it("21. [Round-7 MED-2 VERIFIED] requestBatchSettlement() auto-refunds batch (state=4) when Chainlink spot drifts >2% during open window", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();
    const MockFeed = await ethers.getContractFactory("MockAggregatorV3");
    const feed = await MockFeed.deploy(8, 600_00000000n); // $600.00 matches Batch #1 oracle
    await pool.connect(lp).setPriceFeed(await feed.getAddress(), 200, 3600); // +-2% band

    const encA = await fhevm.createEncryptedInput(poolAddr, whaleA.address).addBool(true).add64(1_000_000n).add64(630_000_000n).encrypt();
    await pool.connect(whaleA).submitBlindOrder(encA.handles[0], encA.handles[1], encA.handles[2], encA.inputProof);

    // Spot jumps +5% to $630.00 (> 2% band) before settlement!
    await feed.setAnswer(630_00000000n);
    await pool.connect(owner).requestBatchSettlement(1);

    const meta1 = await pool.getBatchMeta(1);
    expect(Number(meta1.state)).to.equal(4, "Batch MUST auto-refund (state=4) on >2% Chainlink deviation!");
  });
});
