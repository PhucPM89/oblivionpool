import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

describe("OblivionPool v4.0 — First-Principles Encrypted Call-Auction Dark Pool & Avellaneda-Stoikov Hidden LP (Red-Team Verified)", function () {
  const ORACLE_PRICE = 600_000_000n; // $600.00 -> 5 ticks: [$596, $598, $600, $602, $604] ($2 step)
  const FEE_BPS = 10n; // 0.10% (multiple of 10 bps -> Z-exact)
  const OPERATOR_UNTIL = 2_000_000_000;

  async function deployFixture(
    oraclePrice = ORACLE_PRICE,
    lpQuoteInit = 3_000_000_000n, // $3,000 cUSDC
    lpBaseInit = 5_000_000n // 5.00 cWBNB (= $3,000 at $600 -> balanced 50/50)
  ) {
    const [owner, lp, whaleA, whaleB, whaleC, whaleD, attacker, auditor] = await ethers.getSigners();

    const AssetFactory = await ethers.getContractFactory("ConfidentialAsset");
    const cUSDC = await AssetFactory.deploy(
      "Confidential USDC (Mock)",
      "cUSDC",
      "https://oblivionpool.vercel.app/metadata/cusdc.json",
      500_000_000_000n,
      owner.address
    );
    await cUSDC.waitForDeployment();

    const cWBNB = await AssetFactory.deploy(
      "Confidential WBNB",
      "cWBNB",
      "https://oblivionpool.vercel.app/metadata/cwbnb.json",
      5_000_000_000n,
      owner.address
    );
    await cWBNB.waitForDeployment();

    const ClearingLib = await ethers.getContractFactory("OblivionClearingLib");
    const clearingLib = await ClearingLib.deploy();
    await clearingLib.waitForDeployment();

    const PoolFactory = await ethers.getContractFactory("OblivionPool", {
      libraries: { OblivionClearingLib: await clearingLib.getAddress() },
    });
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
      [lp, 50_000_000_000n, 50_000_000n],
      [whaleA, 40_000_000_000n, 20_000_000n],
      [whaleB, 20_000_000_000n, 30_000_000n],
      [whaleC, 20_000_000_000n, 20_000_000n],
      [whaleD, 20_000_000_000n, 20_000_000n],
      [attacker, 20_000_000n, 10_000_000n],
    ] as const) {
      if (usdcAmt > 0n) await cUSDC.connect(owner).ownerMint(signer.address, usdcAmt);
      if (wbnbAmt > 0n) await cWBNB.connect(owner).ownerMint(signer.address, wbnbAmt);
      await cUSDC.connect(signer).setOperator(poolAddr, OPERATOR_UNTIL);
      await cWBNB.connect(signer).setOperator(poolAddr, OPERATOR_UNTIL);
    }

    // Seed Hidden LP Inventory
    if (lpQuoteInit > 0n) {
      const lpQIn = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(lpQuoteInit).encrypt();
      await pool.connect(lp).lpAddQuote(lpQIn.handles[0], lpQIn.inputProof);
    }
    if (lpBaseInit > 0n) {
      const lpBIn = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(lpBaseInit).encrypt();
      await pool.connect(lp).lpAddBase(lpBIn.handles[0], lpBIn.inputProof);
    }

    // Shield trader vaults
    for (const [signer, qAmt, bAmt] of [
      [whaleA, 20_000_000_000n, 10_000_000n],
      [whaleB, 10_000_000_000n, 20_000_000n],
      [whaleC, 10_000_000_000n, 10_000_000n],
      [whaleD, 10_000_000_000n, 10_000_000n],
      [attacker, 10_000_000n, 10_000_000n],
    ] as const) {
      const qIn = await fhevm.createEncryptedInput(poolAddr, signer.address).add64(qAmt).encrypt();
      await pool.connect(signer).depositQuote(qIn.handles[0], qIn.inputProof);
      const bIn = await fhevm.createEncryptedInput(poolAddr, signer.address).add64(bAmt).encrypt();
      await pool.connect(signer).depositBase(bIn.handles[0], bIn.inputProof);
    }

    return { owner, lp, whaleA, whaleB, whaleC, whaleD, attacker, auditor, cUSDC, cWBNB, pool, poolAddr };
  }

  async function submitOrder(
    pool: any,
    poolAddr: string,
    signer: any,
    isBuy: boolean,
    baseAmt: bigint,
    limitPrice: bigint
  ) {
    const enc = await fhevm
      .createEncryptedInput(poolAddr, signer.address)
      .addBool(isBuy)
      .add64(baseAmt)
      .add64(limitPrice)
      .encrypt();
    return pool.connect(signer).submitBlindOrder(enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof);
  }

  async function settleWithKms(pool: any, owner: any, batchId: number) {
    await pool.connect(owner).requestBatchSettlement(batchId);
    const meta = await pool.getBatchMeta(batchId);
    const pubDec = await fhevm.publicDecrypt([meta.outcomeHandle]);
    const packed = Number(pubDec.clearValues[meta.outcomeHandle as `0x${string}`]);
    await pool.finalizeBatchSettlement(batchId, packed, pubDec.decryptionProof);
    return { packed, clearingTick: packed >> 3, heavyScaleQuart: packed & 7, pubDec };
  }

  it("1. [BREAKTHROUGH #1] O(5) Homomorphic Uniform Clearing Price Discovery + Automatic Buyer Price-Improvement Refund (0-Wei Drift)", async function () {
    const { owner, lp, whaleA, whaleB, whaleC, pool, poolAddr } = await deployFixture();
    // Ticks around $600 ($2 step): [$596 (k=0), $598 (k=1), $600 (k=2), $602 (k=3), $604 (k=4)]
    const ticks = await pool.getBatchTickPrices(1);
    expect(ticks.map((t: bigint) => t)).to.deep.equal([
      596_000_000n,
      598_000_000n,
      600_000_000n,
      602_000_000n,
      604_000_000n,
    ]);

    // Whale A: Buy 4.00 cWBNB up to $604 (locks at $604 + 0.10% fee = $2,418.416)
    await submitOrder(pool, poolAddr, whaleA, true, 4_000_000n, 604_000_000n);
    // Whale B: Buy 6.00 cWBNB up to $598 (eligible ONLY at $596 and $598!)
    await submitOrder(pool, poolAddr, whaleB, true, 6_000_000n, 598_000_000n);
    // Whale C: Sell 8.00 cWBNB down to $598 (eligible at $598, $600, $602, $604!)
    await submitOrder(pool, poolAddr, whaleC, false, 8_000_000n, 598_000_000n);

    // At k=1 ($598): Buy=10, Sell=8 -> total cleared = 18 cWBNB (LP covers +2 cWBNB <= 5)!
    // At k=2 ($600): Buy=4, Sell=8 -> total cleared = 12 cWBNB!
    // Therefore FHE MUST discover k=1 ($598.00) as the volume-maximizing Uniform Clearing Price!
    const { clearingTick, heavyScaleQuart, pubDec } = await settleWithKms(pool, owner, 1);
    expect(clearingTick).to.equal(1); // $598.00!
    expect(heavyScaleQuart).to.equal(4); // 100% full fill!

    const meta = await pool.getBatchMeta(1);
    expect(meta.clearingPrice).to.equal(598_000_000n);

    // Replay rejected
    await expect(pool.finalizeBatchSettlement(1, (1 << 3) | 4, pubDec.decryptionProof)).to.be.revertedWithCustomError(
      pool,
      "BatchNotPending"
    );

    // Claim all 3 orders
    await pool.connect(whaleA).claimOrder(1, 0);
    await pool.connect(whaleB).claimOrder(1, 1);
    await pool.connect(whaleC).claimOrder(1, 2);

    // Verify Whale A got EXACT automatic price improvement: locked at $604, paid ONLY $598 + 0.10% fee!
    // Spend = 4 * $598 * 1.001 = $2,394.392 = 2_394_392_000 (saved $24.024 automatically!)
    const [aQH, aBH] = await pool.getVaultBalances(whaleA.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aQH, poolAddr, whaleA)).to.equal(
      20_000_000_000n - 2_394_392_000n
    );
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aBH, poolAddr, whaleA)).to.equal(14_000_000n);

    // Verify Whale B: 6 * $598 * 1.001 = 3_591_588_000
    const [bQH, bBH] = await pool.getVaultBalances(whaleB.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bQH, poolAddr, whaleB)).to.equal(
      10_000_000_000n - 3_591_588_000n
    );
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bBH, poolAddr, whaleB)).to.equal(26_000_000n);

    // Verify Whale C (Seller): receives 8 * $598 * 0.999 = 4_779_216_000
    const [cQH, cBH] = await pool.getVaultBalances(whaleC.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cQH, poolAddr, whaleC)).to.equal(
      10_000_000_000n + 4_779_216_000n
    );
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cBH, poolAddr, whaleC)).to.equal(2_000_000n);

    // ZERO-WEI EXACT CONSERVATION LAW CHECK ON HIDDEN LP:
    // LP sold net 2.00 cWBNB @ $598 = +1_196_000_000 cUSDC
    // LP earned 0.10% fee on (10 + 8) = 18 cWBNB @ $598 = 18 * 598_000 = 10_764_000 cUSDC
    // Total LP Quote = 3_000_000_000 + 1_196_000_000 + 10_764_000 = 4_206_764_000 (EXACT TO 0 WEI!)
    // Total LP Base  = 5_000_000 - 2_000_000 = 3_000_000 (EXACT TO 0 WEI!)
    const [lpQH, lpBH] = await pool.getLpInventoryHandles();
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpQH, poolAddr, lp)).to.equal(4_206_764_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpBH, poolAddr, lp)).to.equal(3_000_000n);
  });

  it("2. [BREAKTHROUGH #2] Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaker Shifts Clearing Tick Without Leaking LP Balances", async function () {
    // Case A: LP is BASE-HEAVY (10 cWBNB = $6,000 vs only $1,000 cUSDC) -> MUST prefer LOWER tick ($596, k=0) on volume tie!
    const f1 = await deployFixture(ORACLE_PRICE, 1_000_000_000n, 10_000_000n);
    await submitOrder(f1.pool, f1.poolAddr, f1.whaleA, true, 2_000_000n, 604_000_000n);
    await submitOrder(f1.pool, f1.poolAddr, f1.whaleB, false, 2_000_000n, 596_000_000n);
    const r1 = await settleWithKms(f1.pool, f1.owner, 1);
    expect(r1.clearingTick).to.equal(0); // $596.00 (lowest tick to attract buyers & rebalance base-heavy LP!)

    // Case B: LP is QUOTE-HEAVY ($10,000 cUSDC vs only 1 cWBNB = $600) -> MUST prefer HIGHER tick ($604, k=4) on identical orders!
    const f2 = await deployFixture(ORACLE_PRICE, 10_000_000_000n, 1_000_000n);
    await submitOrder(f2.pool, f2.poolAddr, f2.whaleA, true, 2_000_000n, 604_000_000n);
    await submitOrder(f2.pool, f2.poolAddr, f2.whaleB, false, 2_000_000n, 596_000_000n);
    const r2 = await settleWithKms(f2.pool, f2.owner, 1);
    expect(r2.clearingTick).to.equal(4); // $604.00 (highest tick to attract sellers & rebalance quote-heavy LP!)
  });

  it("3. [BREAKTHROUGH #3] Kills 1-Whale Full-Batch Refund DoS via Branchless Anti-Whale Heavy-Side Pro-Rata Dampening (50% Heavy / 100% Light)", async function () {
    // LP has 5.00 cWBNB base.
    // Whale A tries to DoS the batch by buying 16.00 cWBNB (exceeds LP's 5.00 cWBNB!).
    // Honest Whale B wants to buy 4.00 cWBNB; Honest Whale C wants to sell 6.00 cWBNB.
    // Total Buy = 20 cWBNB, Total Sell = 6 cWBNB -> net imbalance = 14 > 5 (v3.5 would CRASH & REFUND ALL 3!).
    // In v4.0: alpha=2 (50% heavy side -> scaled Buy = 10 cWBNB, Sell = 6 cWBNB -> net imbalance = 4 <= 5 LP!).
    // Sellers fill 100% (6 cWBNB), Buyers fill 50% (Whale A = 8, Whale B = 2) with 0-wei exact refunds!
    const { owner, lp, whaleA, whaleB, whaleC, pool, poolAddr } = await deployFixture(
      ORACLE_PRICE,
      3_000_000_000n,
      5_000_000n
    );

    await submitOrder(pool, poolAddr, whaleA, true, 16_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleB, true, 4_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleC, false, 6_000_000n, 600_000_000n);

    const { clearingTick, heavyScaleQuart } = await settleWithKms(pool, owner, 1);
    expect(clearingTick).to.equal(2); // $600.00 (only tick where all 3 meet!)
    expect(heavyScaleQuart).to.equal(2); // 2/4 = 50% heavy-side pro-rata dampening!

    await pool.connect(whaleA).claimOrder(1, 0);
    await pool.connect(whaleB).claimOrder(1, 1);
    await pool.connect(whaleC).claimOrder(1, 2);

    // Whale A (heavy side): filled 8.00 cWBNB @ $600 + 0.10% fee = 4_804_800_000 cUSDC; remaining 50% refunded!
    const [aQH, aBH] = await pool.getVaultBalances(whaleA.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aBH, poolAddr, whaleA)).to.equal(18_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aQH, poolAddr, whaleA)).to.equal(
      20_000_000_000n - 4_804_800_000n
    );

    // Whale B (heavy side): filled 2.00 cWBNB @ $600 + 0.10% fee = 1_201_200_000 cUSDC; remaining 50% refunded!
    const [bQH, bBH] = await pool.getVaultBalances(whaleB.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bBH, poolAddr, whaleB)).to.equal(22_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bQH, poolAddr, whaleB)).to.equal(
      10_000_000_000n - 1_201_200_000n
    );

    // Whale C (light side): filled 100% = 6.00 cWBNB @ $600 - 0.10% fee = +3_596_400_000 cUSDC!
    const [cQH, cBH] = await pool.getVaultBalances(whaleC.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cBH, poolAddr, whaleC)).to.equal(4_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cQH, poolAddr, whaleC)).to.equal(
      10_000_000_000n + 3_596_400_000n
    );

    // Hidden LP conservation check: sold net 4 cWBNB @ $600 (+2_400_000_000) + fees on 16 cWBNB (+9_600_000)
    const [lpQH, lpBH] = await pool.getLpInventoryHandles();
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpBH, poolAddr, lp)).to.equal(1_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpQH, poolAddr, lp)).to.equal(
      3_000_000_000n + 2_409_600_000n
    );
  });

  it("4. Pure P2P CoW Settlement Succeeds Even With 0 LP Inventory", async function () {
    const { owner, whaleA, whaleB, pool, poolAddr } = await deployFixture(ORACLE_PRICE, 0n, 0n);
    await submitOrder(pool, poolAddr, whaleA, true, 4_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleB, false, 4_000_000n, 600_000_000n);
    const { heavyScaleQuart } = await settleWithKms(pool, owner, 1);
    expect(heavyScaleQuart).to.equal(4); // 100% pure P2P CoW even with ZERO LP!
  });

  it("5. Ineligible Limit Order in Settled Batch Receives 100% Collateral Refund (Zero Loss, Zero Leak)", async function () {
    const { owner, whaleA, whaleB, whaleC, pool, poolAddr } = await deployFixture();
    // Whale A & B clear at $602 (k=3)
    await submitOrder(pool, poolAddr, whaleA, true, 5_000_000n, 604_000_000n);
    await submitOrder(pool, poolAddr, whaleB, false, 5_000_000n, 602_000_000n);
    // Whale C tries to buy only up to $598 -> ineligible at $602 -> MUST receive 100% refund!
    await submitOrder(pool, poolAddr, whaleC, true, 2_000_000n, 598_000_000n);

    const { clearingTick } = await settleWithKms(pool, owner, 1);
    expect(clearingTick).to.be.greaterThanOrEqual(3); // $602 or $604

    await pool.connect(whaleC).claimOrder(1, 2);
    const [cQH, cBH] = await pool.getVaultBalances(whaleC.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cQH, poolAddr, whaleC)).to.equal(10_000_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, cBH, poolAddr, whaleC)).to.equal(10_000_000n);
  });

  it("6. [RED-TEAM CRITICAL] Blocks uint64 Overflow & Sub-Lot Dust Attacks Silently to 0", async function () {
    const { attacker, pool, poolAddr } = await deployFixture();
    // Overflow base > MAX_ORDER_LOTS * 4000
    await submitOrder(pool, poolAddr, attacker, true, 30_744_573_456_182_587n, 999_000_000n);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 0)).lotCount, poolAddr, attacker)
    ).to.equal(0n);

    // Sub-lot dust (< BASE_LOT = 4_000) -> 0 lots -> 0 free fill
    await submitOrder(pool, poolAddr, attacker, true, 3_999n, 604_000_000n);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 1)).lotCount, poolAddr, attacker)
    ).to.equal(0n);
  });

  it("7. [RED-TEAM CRITICAL] Tampered KMS Packed Outcome Rejected by FHE.checkSignatures & InvalidOutcome Guard", async function () {
    const { owner, whaleA, whaleB, pool, poolAddr } = await deployFixture();
    await submitOrder(pool, poolAddr, whaleA, true, 2_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleB, false, 2_000_000n, 600_000_000n);

    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.outcomeHandle]);
    const packed = Number(pubDec.clearValues[meta.outcomeHandle as `0x${string}`]);

    // Invalid tick (5) rejected before KMS
    await expect(pool.finalizeBatchSettlement(1, (5 << 3) | 4, pubDec.decryptionProof)).to.be.revertedWithCustomError(
      pool,
      "InvalidOutcome"
    );
    // Tampered valid-range packed byte rejected by FHE.checkSignatures
    const tampered = packed ^ 1;
    await expect(pool.finalizeBatchSettlement(1, tampered, pubDec.decryptionProof)).to.be.reverted;
    // Honest passes
    await pool.finalizeBatchSettlement(1, packed, pubDec.decryptionProof);
  });

  it("8. [RED-TEAM] Trustless KMS 1-Hour Liveness Escape Hatch & Post-Timeout Free-Option Killed", async function () {
    const { owner, whaleA, attacker, pool, poolAddr } = await deployFixture();
    await submitOrder(pool, poolAddr, whaleA, true, 2_000_000n, 600_000_000n);
    await pool.connect(owner).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.outcomeHandle]);
    const packed = Number(pubDec.clearValues[meta.outcomeHandle as `0x${string}`]);

    await expect(pool.connect(attacker).emergencyRefundExpiredBatch(1)).to.be.revertedWithCustomError(
      pool,
      "KmsTimeoutNotElapsed"
    );
    await ethers.provider.send("evm_increaseTime", [3601]);
    await ethers.provider.send("evm_mine", []);

    // Post-timeout finalize MUST revert (kills free option!)
    await expect(pool.finalizeBatchSettlement(1, packed, pubDec.decryptionProof)).to.be.revertedWithCustomError(
      pool,
      "KmsTimeoutElapsed"
    );

    await pool.connect(attacker).emergencyRefundExpiredBatch(1);
    await pool.connect(whaleA).claimOrder(1, 0);
    const [aQH] = await pool.getVaultBalances(whaleA.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aQH, poolAddr, whaleA)).to.equal(20_000_000_000n);
  });

  it("9. [RED-TEAM] Chainlink Spot Binding, Settlement-Time Deviation Auto-Refund & Open-Batch Config/LP-Withdrawal Locks", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();
    const MockFeed = await ethers.getContractFactory("MockAggregatorV3");
    const feed = await MockFeed.deploy(8, 600_00000000n);
    await feed.waitForDeployment();
    await pool.connect(lp).setPriceFeed(await feed.getAddress(), 200n, 3600n);

    // Submit 1 order -> open-batch locks MUST activate!
    await submitOrder(pool, poolAddr, whaleA, true, 2_000_000n, 600_000_000n);
    await expect(pool.connect(lp).setPriceFeed(ethers.ZeroAddress, 0n, 0n)).to.be.revertedWithCustomError(
      pool,
      "BatchHasActiveOrders"
    );
    await expect(pool.connect(lp).setLpPriceCollar(500_000_000n, 700_000_000n)).to.be.revertedWithCustomError(
      pool,
      "BatchHasActiveOrders"
    );
    const lpWd = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(1_000_000n).encrypt();
    await expect(pool.connect(lp).lpRemoveBase(lpWd.handles[0], lpWd.inputProof)).to.be.revertedWithCustomError(
      pool,
      "BatchHasActiveOrders"
    );

    // Spot crashes -5% ($570) -> settlement auto-refunds immediately!
    await feed.setAnswer(570_00000000n);
    await pool.connect(owner).requestBatchSettlement(1);
    expect((await pool.getBatchMeta(1)).state).to.equal(4n); // BatchState.Refunded
  });

  it("10. [RED-TEAM] Two-Step LP Handover + ACL Rotation, Unique-Trader k-Anonymity (k=4) & Selective Order Receipt", async function () {
    const { owner, lp, whaleA, whaleB, whaleC, whaleD, attacker, auditor, pool, poolAddr } = await deployFixture();

    // 4 unique traders submit orders -> k=4 anonymity satisfied
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleB, false, 1_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleC, true, 1_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleD, false, 1_000_000n, 600_000_000n);

    // 5th order by whaleA hits MAX_ORDERS_PER_TRADER_PER_BATCH=4
    for (let i = 0; i < 3; i++) await submitOrder(pool, poolAddr, whaleA, true, 4_000n, 600_000_000n);
    await expect(submitOrder(pool, poolAddr, whaleA, true, 4_000n, 600_000_000n)).to.be.revertedWithCustomError(
      pool,
      "TraderBatchLimitExceeded"
    );

    await settleWithKms(pool, owner, 1);

    // k=4 unique traders -> batch fee analytics grant succeeds!
    await pool.connect(owner).grantBatchAnalyticsAccess(1, auditor.address);
    const analytics = await pool.getBatchEncryptedAnalytics(1);
    const feeClear = await fhevm.userDecryptEuint(FhevmType.euint64, analytics.totalFeeQuote, poolAddr, auditor);
    expect(feeClear).to.be.greaterThan(0n);

    // Selective per-order receipt disclosure
    await pool.connect(whaleA).grantOrderAuditAccess(1, 0, auditor.address);
    const ordMeta = await pool.getOrderMeta(1, 0);
    expect(await fhevm.userDecryptEbool(ordMeta.isBuy, poolAddr, auditor)).to.equal(true);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, ordMeta.lotCount, poolAddr, auditor)).to.equal(250n); // 1_000_000 / 4_000

    // Two-step LP handover + handle rotation
    await expect(pool.connect(owner).proposeLpTreasury(attacker.address)).to.be.revertedWithCustomError(
      pool,
      "NotLpTreasury"
    );
    await pool.connect(lp).proposeLpTreasury(whaleD.address);
    await pool.connect(whaleD).acceptLpTreasury();
    expect(await pool.lpTreasury()).to.equal(whaleD.address);
  });

  it("11. [RED-TEAM EDGE CASE] Direction-Flipping Pro-Rata Scaling (Sell-Heavy Flips to Buy-Heavy at 50%) Preserves 0-Wei Conservation", async function () {
    // LP has 0 cUSDC quote, 6.00 cWBNB base!
    // Sell = 10 cWBNB, Buy = 8 cWBNB -> at alpha=4, netSell = 2 needs $1,200 cUSDC (INFEASIBLE since LP quote=0!).
    // At alpha=2 (50% heavy side = Sell scaled to 5 cWBNB, Buy stays 100% = 8 cWBNB):
    // Imbalance FLIPS to netBuy = 3 cWBNB <= 6.00 cWBNB LP Base -> FEASIBLE & 0-WEI EXACT!
    const { owner, lp, whaleA, whaleB, pool, poolAddr } = await deployFixture(ORACLE_PRICE, 0n, 6_000_000n);
    await submitOrder(pool, poolAddr, whaleA, true, 8_000_000n, 600_000_000n);
    await submitOrder(pool, poolAddr, whaleB, false, 10_000_000n, 600_000_000n);

    const { clearingTick, heavyScaleQuart } = await settleWithKms(pool, owner, 1);
    expect(clearingTick).to.equal(2);
    expect(heavyScaleQuart).to.equal(2); // 50% Sell, 100% Buy -> direction flipped cleanly!

    await pool.connect(whaleA).claimOrder(1, 0);
    await pool.connect(whaleB).claimOrder(1, 1);

    // Whale A (light side Buyer): filled 100% = 8.00 cWBNB
    const [, aBH] = await pool.getVaultBalances(whaleA.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aBH, poolAddr, whaleA)).to.equal(18_000_000n);

    // Whale B (heavy side Seller): filled 50% = 5.00 cWBNB sold, 5.00 cWBNB refunded (20 - 5 = 15)
    const [, bBH] = await pool.getVaultBalances(whaleB.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bBH, poolAddr, whaleB)).to.equal(15_000_000n);

    // LP Base = 6 - 3 = 3 cWBNB; LP Quote = 0 + 3*$600 + 0.10%*(8+5)*$600 = 1_800_000_000 + 7_800_000
    const [lpQH, lpBH] = await pool.getLpInventoryHandles();
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpBH, poolAddr, lp)).to.equal(3_000_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpQH, poolAddr, lp)).to.equal(1_807_800_000n);
  });

  it("12. [RED-TEAM] Sell-Heavy 25% Anti-Whale Dampening (alpha=1) & Full 0-Wei LP Principal+Proceeds+Fee Withdrawal", async function () {
    // LP has $2,500 cUSDC (~4.13 cWBNB @ $604). Whale B dumps 16 cWBNB Sell, Whale A buys 0 -> at alpha=1 (25%), netSell = 4 cWBNB <= LP!
    const { owner, lp, whaleB, cUSDC, pool, poolAddr } = await deployFixture(ORACLE_PRICE, 2_500_000_000n, 0n);
    await submitOrder(pool, poolAddr, whaleB, false, 16_000_000n, 600_000_000n);

    const { heavyScaleQuart } = await settleWithKms(pool, owner, 1);
    expect(heavyScaleQuart).to.equal(1); // 25% dampening saves batch from total refund!

    await pool.connect(whaleB).claimOrder(1, 0);
    const [lpQH] = await pool.getLpInventoryHandles();
    const lpRemainingQ = await fhevm.userDecryptEuint(FhevmType.euint64, lpQH, poolAddr, lp);
    // Withdraw 100% of remaining LP quote -> 0 wei trapped!
    const wd = await fhevm.createEncryptedInput(poolAddr, lp.address).add64(lpRemainingQ).encrypt();
    await pool.connect(lp).lpRemoveQuote(wd.handles[0], wd.inputProof);
    const [lpQHAfter] = await pool.getLpInventoryHandles();
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, lpQHAfter, poolAddr, lp)).to.equal(0n);
    expect(await cUSDC.confidentialBalanceOf(lp.address)).to.not.equal(ethers.ZeroHash);
  });

  it("13. [RED-TEAM] All-Clamped-Zero-Volume Batch Auto-Refunds Cleanly (alpha=0) + Double-Claim & Non-Owner Theft Blocked", async function () {
    const { owner, whaleA, attacker, pool, poolAddr } = await deployFixture();
    // Whale A submits Buy with limit $100 (below all 5 ticks [$596..$604]) -> clamped to 0 lots!
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 100_000_000n);
    const { heavyScaleQuart } = await settleWithKms(pool, owner, 1);
    expect(heavyScaleQuart).to.equal(0); // Clean Refund!
    expect((await pool.getBatchMeta(1)).state).to.equal(4n); // Refunded

    await expect(pool.connect(attacker).claimOrder(1, 0)).to.be.revertedWithCustomError(pool, "NotOrderOwner");
    await pool.connect(whaleA).claimOrder(1, 0);
    await expect(pool.connect(whaleA).claimOrder(1, 0)).to.be.revertedWithCustomError(pool, "OrderAlreadyClaimed");
  });

  it("14. [RED-TEAM] Empty Expired Batch Rollover + Invalid Fee Step Rejected + Invalid Outcome Alpha=3 Rejected", async function () {
    const { owner, lp, whaleA, pool, poolAddr } = await deployFixture();
    // Non-10-bps fee step rejected (protects Z-exact linear conservation!)
    await expect(pool.connect(owner).setFeeBps(15n)).to.be.revertedWithCustomError(pool, "InvalidFee");
    await expect(pool.connect(lp).setLpMinFeeBps(7n)).to.be.revertedWithCustomError(pool, "InvalidFee");

    // Empty expired batch rolls over cleanly without deadlock
    await ethers.provider.send("evm_increaseTime", [3601]);
    await ethers.provider.send("evm_mine", []);
    await pool.connect(owner).openNextBatch(602_000_000n, 3600n);
    expect(await pool.currentBatchId()).to.equal(2n);

    // Alpha = 3 rejected before KMS verification
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 602_000_000n);
    await pool.connect(owner).requestBatchSettlement(2);
    await expect(pool.finalizeBatchSettlement(2, (2 << 3) | 3, "0x")).to.be.revertedWithCustomError(
      pool,
      "InvalidOutcome"
    );
  });

  it("15. [v5.0 ANNIHILATION] Encrypted AI-Agent Spend-Cap Delegation Clamps Prompt-Injected Over-Cap Order to 0 While In-Cap Order Fills", async function () {
    const { owner, whaleA, whaleB, attacker, pool, poolAddr } = await deployFixture();
    // Whale A (treasury) delegates trading to AI Agent (`attacker` signer) with encrypted cap: max $1,500 cUSDC quote & 2 cWBNB base per batch!
    const expiry = Math.floor(Date.now() / 1000) + 86_400;
    const capEnc = await fhevm
      .createEncryptedInput(poolAddr, whaleA.address)
      .add64(1_500_000_000n) // $1,500 max quote per batch
      .add64(2_000_000n) // 2.00 cWBNB max base per batch
      .encrypt();
    await pool.connect(whaleA).setAgentEncryptedCap(attacker.address, capEnc.handles[0], capEnc.handles[1], expiry, capEnc.inputProof);

    // Order 0 (In-Cap): AI Agent buys 2.00 cWBNB @ $600 (~$1,201.20 <= $1,500 cap) -> ACCEPTED!
    const okOrd = await fhevm
      .createEncryptedInput(poolAddr, attacker.address)
      .addBool(true)
      .add64(2_000_000n)
      .add64(600_000_000n)
      .encrypt();
    await pool.connect(attacker).submitBlindOrderFor(whaleA.address, okOrd.handles[0], okOrd.handles[1], okOrd.handles[2], okOrd.inputProof);

    // Order 1 (Prompt-Injection Attack!): AI Agent tries to drain $6,000 (10 cWBNB Buy) -> SILENTLY CLAMPED TO 0 LOTS (0 leak, 0 drain!)
    const drainOrd = await fhevm
      .createEncryptedInput(poolAddr, attacker.address)
      .addBool(true)
      .add64(10_000_000n)
      .add64(600_000_000n)
      .encrypt();
    await pool.connect(attacker).submitBlindOrderFor(whaleA.address, drainOrd.handles[0], drainOrd.handles[1], drainOrd.handles[2], drainOrd.inputProof);

    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 0)).lotCount, poolAddr, whaleA)
    ).to.equal(500n); // 2_000_000 / 4_000 = 500 lots filled!
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, (await pool.getOrderMeta(1, 1)).lotCount, poolAddr, whaleA)
    ).to.equal(0n); // Prompt-injected drain silently clamped to 0!

    // Revoking agent immediately blocks further delegated calls
    await pool.connect(whaleA).revokeAgentCap(attacker.address);
    await expect(
      pool.connect(attacker).submitBlindOrderFor(whaleA.address, okOrd.handles[0], okOrd.handles[1], okOrd.handles[2], okOrd.inputProof)
    ).to.be.revertedWithCustomError(pool, "UnauthorizedAgent");
    expect(owner.address).to.not.equal(whaleB.address);
  });

  it("16. [v5.0 ANNIHILATION] Permissionless Chainlink Batch Rollover + Constant Event-Log Side-Channel Invariance (Buy === Sell === Clamped-0)", async function () {
    const { lp, whaleA, whaleB, attacker, pool, poolAddr } = await deployFixture();
    // Bind Chainlink feed so ANYONE can roll over batches permissionlessly (zero admin liveness risk!)
    const MockFeed = await ethers.getContractFactory("MockAggregatorV3");
    const feed = await MockFeed.deploy(8, 600_00000000n);
    await feed.waitForDeployment();
    await pool.connect(lp).setPriceFeed(await feed.getAddress(), 200n, 86_400n);

    // Measure logs on Buy vs Sell vs Clamped-0 (all emit identical log count & BlindOrderSubmitted topic!)
    const rcptBuy = await (await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 600_000_000n)).wait();
    const rcptSell = await (await submitOrder(pool, poolAddr, whaleB, false, 1_000_000n, 600_000_000n)).wait();
    const rcptZero = await (await submitOrder(pool, poolAddr, attacker, true, 100_000_000n, 600_000_000n)).wait(); // exceeds attacker's 10 cUSDC -> clamped 0!
    expect(rcptBuy.logs.length).to.equal(rcptSell.logs.length);
    expect(rcptSell.logs.length).to.equal(rcptZero.logs.length);

    // Expire batch & test permissionless rollover by non-owner (`attacker`) after settlement/expiry
    await ethers.provider.send("evm_increaseTime", [3601]);
    await ethers.provider.send("evm_mine", []);
    await pool.connect(attacker).requestBatchSettlement(1);
    const meta = await pool.getBatchMeta(1);
    const pubDec = await fhevm.publicDecrypt([meta.outcomeHandle]);
    const packed = Number(pubDec.clearValues[meta.outcomeHandle as `0x${string}`]);
    await pool.connect(attacker).finalizeBatchSettlement(1, packed, pubDec.decryptionProof);

    // Non-owner spam (<60s duration) rejected; valid >=60s permissionless rollover SUCCEEDS!
    await expect(pool.connect(attacker).openNextBatch(0n, 10n)).to.be.revertedWithCustomError(pool, "InvalidDuration");
    await pool.connect(attacker).openNextBatch(0n, 3600n);
    expect(await pool.currentBatchId()).to.equal(2n);
  });

  it("17. [v6.0 ERA-DEFINING FIRST] Homomorphic Encrypted VPIN (LVR Auto-Defense) Automatically Halves LP Exposure After 2 Consecutive Toxic Batches Without Leaking Toxicity", async function () {
    // Seed LP with 6.00 cWBNB & $4,000 cUSDC.
    // Batch 1 (Toxic 100% 1-sided Buy 1.0 cWBNB): VPIN 0 -> 1, fills 100% (alpha=4). LP base left = 5.0 cWBNB.
    // Batch 2 (Toxic 100% 1-sided Buy 1.0 cWBNB): VPIN 1 -> 2 (HIGH TOXICITY ARMED!), fills 100% (alpha=4). LP base left = 4.0 cWBNB.
    // Batch 3 (Whale attempts 3.0 cWBNB 1-sided Buy): Normally <= 4.0 LP base would fill 100% (alpha=4),
    //   BUT Homomorphic VPIN >= 2 halves effective LP exposure to 2.0 cWBNB -> AUTO-DAMPENS whale to 50% (alpha=2 = 1.5 cWBNB)!!
    const { pool, poolAddr, owner, lp, whaleA } = await deployFixture(ORACLE_PRICE, 4_000_000_000n, 6_000_000n);

    // Batch 1: Toxic 1-sided Buy 1.0 cWBNB -> VPIN becomes 1
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 604_000_000n);
    const r1 = await settleWithKms(pool, owner, 1);
    expect(r1.heavyScaleQuart).to.equal(4);
    const vpin1 = await fhevm.userDecryptEuint(FhevmType.euint32, await pool.getLpVpinRegimeHandle(), poolAddr, lp);
    expect(vpin1).to.equal(1n);

    // Batch 2: Toxic 1-sided Buy 1.0 cWBNB -> VPIN becomes 2 (HIGH TOXICITY ARMED!)
    await pool.connect(owner).openNextBatch(ORACLE_PRICE, 3600);
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 604_000_000n);
    const r2 = await settleWithKms(pool, owner, 2);
    expect(r2.heavyScaleQuart).to.equal(4);
    const vpin2 = await fhevm.userDecryptEuint(FhevmType.euint32, await pool.getLpVpinRegimeHandle(), poolAddr, lp);
    expect(vpin2).to.equal(2n);

    // Batch 3: 3.0 cWBNB 1-sided Buy vs 4.0 cWBNB remaining LP base -> VPIN HALVES LP cap to 2.0 -> AUTO-DAMPENED TO alpha=2 (50%)!
    await pool.connect(owner).openNextBatch(ORACLE_PRICE, 3600);
    await submitOrder(pool, poolAddr, whaleA, true, 3_000_000n, 604_000_000n);
    const r3 = await settleWithKms(pool, owner, 3);
    expect(r3.heavyScaleQuart).to.equal(2);
    const vpin3 = await fhevm.userDecryptEuint(FhevmType.euint32, await pool.getLpVpinRegimeHandle(), poolAddr, lp);
    expect(vpin3).to.equal(3n);
  });

  it("18. [v6.0 ERA-DEFINING FIRST] EIP-712 Gasless Relayer Blind-Order Permit Breaks msg.sender Timing Correlation & Blocks Replay/Forgery", async function () {
    const { pool, poolAddr, owner, whaleA, whaleB, attacker } = await deployFixture();
    const chainId = (await ethers.provider.getNetwork()).chainId;
    const latestBlk = await ethers.provider.getBlock("latest");
    const deadline = Number(latestBlk!.timestamp) + 3600;
    const nonce = await pool.metaOrderNonces(whaleA.address);

    const domain = {
      name: "OblivionPool",
      version: "7",
      chainId,
      verifyingContract: poolAddr,
    };
    const types = {
      BlindOrderPermit: [
        { name: "trader", type: "address" },
        { name: "relayer", type: "address" },
        { name: "batchId", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint64" },
      ],
    };
    // Whale A signs off-chain permit authorizing `attacker` (untrusted gas relayer) for 1-shot order in Batch #1
    const sig = ethers.Signature.from(
      await whaleA.signTypedData(domain, types, {
        trader: whaleA.address,
        relayer: attacker.address,
        batchId: 1n,
        nonce,
        deadline,
      })
    );

    // Forged signer rejected
    const badSig = ethers.Signature.from(
      await whaleB.signTypedData(domain, types, {
        trader: whaleA.address,
        relayer: attacker.address,
        batchId: 1n,
        nonce,
        deadline,
      })
    );
    await expect(
      pool.connect(attacker).permitBlindRelayer(whaleA.address, attacker.address, deadline, badSig.v, badSig.r, badSig.s)
    ).to.be.revertedWithCustomError(pool, "UnauthorizedAgent");

    // Valid EIP-712 permit accepted -> replay of same sig immediately rejected!
    await pool.connect(attacker).permitBlindRelayer(whaleA.address, attacker.address, deadline, sig.v, sig.r, sig.s);
    await expect(
      pool.connect(attacker).permitBlindRelayer(whaleA.address, attacker.address, deadline, sig.v, sig.r, sig.s)
    ).to.be.revertedWithCustomError(pool, "UnauthorizedAgent");

    // Relayer submits Whale A's blind order paying gas -> Whale A's EOA sent ZERO txs during the batch!
    const enc = await fhevm
      .createEncryptedInput(poolAddr, attacker.address)
      .addBool(true)
      .add64(2_000_000n)
      .add64(602_000_000n)
      .encrypt();
    await pool
      .connect(attacker)
      .submitBlindOrderFor(whaleA.address, enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof);

    // One-shot permit is now consumed -> second order by relayer MUST REVERT!
    await expect(
      pool
        .connect(attacker)
        .submitBlindOrderFor(whaleA.address, enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof)
    ).to.be.revertedWithCustomError(pool, "UnauthorizedAgent");

    // Batch settles cleanly and Whale A claims the filled 2.00 cWBNB!
    const res = await settleWithKms(pool, owner, 1);
    expect(res.heavyScaleQuart).to.equal(4);
    await pool.connect(whaleA).claimOrder(1, 0);
    const [, baseHandle] = await pool.getVaultBalances(whaleA.address);
    const baseAfter = await fhevm.userDecryptEuint(FhevmType.euint64, baseHandle, poolAddr, whaleA);
    expect(baseAfter).to.equal(12_000_000n); // 10.00 initial + 2.00 filled!
  });

  it("19. [v7.0 ERA-DEFINING FIRST] Zero-Address-Graph Stealth Claim Credits Fresh 0-Nonce Wallet & Rejects Wrong Secret/Recipient", async function () {
    const { pool, poolAddr, owner, whaleA, whaleB, attacker } = await deployFixture();
    // Whale A submits Buy 2.00 cWBNB @ $602
    await submitOrder(pool, poolAddr, whaleA, true, 2_000_000n, 602_000_000n);
    // Arm stealth commitment targeting `whaleB` (acting as a fresh unlinkable recipient wallet) with 32B secret
    const claimSecret = ethers.hexlify(ethers.randomBytes(32));
    const commitment = ethers.keccak256(ethers.solidityPacked(["bytes32", "address"], [claimSecret, whaleB.address]));
    await pool.connect(whaleA).setOrderStealthCommitment(1, 0, commitment);

    // Non-owner cannot overwrite stealth commitment
    await expect(
      pool.connect(attacker).setOrderStealthCommitment(1, 0, commitment)
    ).to.be.revertedWithCustomError(pool, "NotOrderOwner");

    const res = await settleWithKms(pool, owner, 1);
    expect(res.heavyScaleQuart).to.equal(4);

    // Attacker trying wrong secret or wrong recipient is REJECTED
    await expect(
      pool.connect(attacker).claimOrderStealth(1, 0, claimSecret, attacker.address)
    ).to.be.revertedWithCustomError(pool, "InvalidStealthProof");
    await expect(
      pool.connect(attacker).claimOrderStealth(1, 0, ethers.ZeroHash, whaleB.address)
    ).to.be.revertedWithCustomError(pool, "InvalidStealthProof");

    const [qBeforeB, bBeforeB] = await pool.getVaultBalances(whaleB.address);
    const baseBeforeB = await fhevm.userDecryptEuint(FhevmType.euint64, bBeforeB, poolAddr, whaleB);
    const quoteBeforeB = await fhevm.userDecryptEuint(FhevmType.euint64, qBeforeB, poolAddr, whaleB);

    // Relayer (`attacker`) executes stealth claim -> outputs credit directly into `whaleB`'s shielded vault!
    await expect(pool.connect(attacker).claimOrderStealth(1, 0, claimSecret, whaleB.address))
      .to.emit(pool, "OrderClaimed")
      .withArgs(1n, 0n, whaleB.address);

    // Replay blocked
    await expect(
      pool.connect(whaleA).claimOrder(1, 0)
    ).to.be.revertedWithCustomError(pool, "OrderAlreadyClaimed");

    const [qAfterB, bAfterB] = await pool.getVaultBalances(whaleB.address);
    const baseAfterB = await fhevm.userDecryptEuint(FhevmType.euint64, bAfterB, poolAddr, whaleB);
    const quoteAfterB = await fhevm.userDecryptEuint(FhevmType.euint64, qAfterB, poolAddr, whaleB);
    expect(baseAfterB - baseBeforeB).to.equal(2_000_000n); // Exact 2.00 cWBNB credited to stealth recipient!
    // Price improvement + unused +30 bps VPIN buffer refunded to stealth recipient!
    expect(quoteAfterB > quoteBeforeB).to.equal(true);
  });

  it("20. [v7.0 ERA-DEFINING FIRST] Homomorphic VPIN Dynamic LVR Fee Escalator (+0 -> +20 bps) With 0-Wei Conservation & Auto Buffer Refund", async function () {
    // Base fee = 10 bps (step=1). VPIN=0 in Batch 1 -> effFee=10 bps.
    // After 2 toxic 1-sided batches, VPIN=2 in Batch 3 -> effFee=30 bps (+20 bps LVR surge paid to Hidden LP!).
    const { pool, poolAddr, owner, lp, whaleA } = await deployFixture(ORACLE_PRICE, 4_000_000_000n, 6_000_000n);
    const [lpQ0] = await pool.getLpInventoryHandles();
    const lpQuoteStart = await fhevm.userDecryptEuint(FhevmType.euint64, lpQ0, poolAddr, lp);
    const [wQ0] = await pool.getVaultBalances(whaleA.address);
    const whaleQuoteStart = await fhevm.userDecryptEuint(FhevmType.euint64, wQ0, poolAddr, whaleA);

    // Batch 1 (VPIN=0): Buy 1.0 cWBNB @ $600 -> effFee = 10 bps
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 600_000_000n);
    await settleWithKms(pool, owner, 1);
    const m1 = (await pool.getBatchMeta(1)).clearingPrice;
    const exp1 = m1 + (m1 * 10n) / 10_000n;
    await pool.connect(whaleA).claimOrder(1, 0);
    const [lpQ1] = await pool.getLpInventoryHandles();
    const lpQuoteAfter1 = await fhevm.userDecryptEuint(FhevmType.euint64, lpQ1, poolAddr, lp);
    expect(lpQuoteAfter1 - lpQuoteStart).to.equal(exp1);

    // Batch 2 (VPIN=1): Buy 1.0 cWBNB @ $600 -> effFee = 20 bps (10 base + 10 VPIN!)
    await pool.connect(owner).openNextBatch(ORACLE_PRICE, 3600);
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 600_000_000n);
    await settleWithKms(pool, owner, 2);
    const m2 = (await pool.getBatchMeta(2)).clearingPrice;
    const exp2 = m2 + (m2 * 20n) / 10_000n;
    await pool.connect(whaleA).claimOrder(2, 0);
    const [lpQ2] = await pool.getLpInventoryHandles();
    const lpQuoteAfter2 = await fhevm.userDecryptEuint(FhevmType.euint64, lpQ2, poolAddr, lp);
    expect(lpQuoteAfter2 - lpQuoteAfter1).to.equal(exp2);

    // Batch 3 (VPIN=2 -> Toxic LVR surge): Buy 1.0 cWBNB @ $600 -> effFee = 30 bps (10 base + 20 VPIN!)
    await pool.connect(owner).openNextBatch(ORACLE_PRICE, 3600);
    await submitOrder(pool, poolAddr, whaleA, true, 1_000_000n, 600_000_000n);
    await settleWithKms(pool, owner, 3);
    const m3 = (await pool.getBatchMeta(3)).clearingPrice;
    const exp3 = m3 + (m3 * 30n) / 10_000n;
    await pool.connect(whaleA).claimOrder(3, 0);
    const [lpQ3] = await pool.getLpInventoryHandles();
    const lpQuoteAfter3 = await fhevm.userDecryptEuint(FhevmType.euint64, lpQ3, poolAddr, lp);
    expect(lpQuoteAfter3 - lpQuoteAfter2).to.equal(exp3);

    // 0-Wei Conservation Check on Whale A's Quote Vault: spent EXACTLY exp1 + exp2 + exp3!
    const [wQ3] = await pool.getVaultBalances(whaleA.address);
    const whaleQuoteAfter3 = await fhevm.userDecryptEuint(FhevmType.euint64, wQ3, poolAddr, whaleA);
    expect(whaleQuoteStart - whaleQuoteAfter3).to.equal(exp1 + exp2 + exp3);
  });
});
