# OblivionPool v3.3 — Encrypted-Direction CoW Dark Pool & Hidden LP Engine on BNB Chain

> **BNB Chain Privacy Hackathon — Track Zama (`FHEVM + OpenZeppelin ERC-7984`)**  
> Red-Team Hardened Multi-Party Homomorphic CoW (Coincidence of Wants) Netting Dark Pool & Hidden LP Inventory Engine live on **BNB Smart Chain Testnet (Chain ID 97)**, natively paired with Zama's official **`cUSDCMock` (`ERC-7984`)**, on-chain **Chainlink BNB/USD (`AggregatorV3Interface`)**, and **Exact-Match Source Verified on Sourcify**.

[![CI](https://github.com/PhucPM89/oblivionpool/actions/workflows/ci.yml/badge.svg)](https://github.com/PhucPM89/oblivionpool/actions/workflows/ci.yml)

- **Live Web App (Vercel):** https://oblivionpool.vercel.app
- **OblivionPool v3.3 (BSC Testnet · Exact-Match Verified):** [`0x440c567966F0a0644f67b1568cEaF07190608A08`](https://testnet.bscscan.com/address/0x440c567966F0a0644f67b1568cEaF07190608A08) · [Sourcify Exact Match](https://repo.sourcify.dev/97/0x440c567966F0a0644f67b1568cEaF07190608A08)
- **cWBNB v3.3 (`ERC-7984` · Exact-Match Verified):** [`0x66D64d677297274FeD7611414e6C0F11d4B2d1D0`](https://testnet.bscscan.com/address/0x66D64d677297274FeD7611414e6C0F11d4B2d1D0) · [Sourcify Exact Match](https://repo.sourcify.dev/97/0x66D64d677297274FeD7611414e6C0F11d4B2d1D0)
- **Zama Official `cUSDCMock` (`ERC-7984`):** [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)
- **Zama KMS 1-Bit Finalization Proof (Batch #1):** [`0xe55d302e4bdb56edf26136257b2379f096866c27c28d14e59890d15ad510cd91`](https://testnet.bscscan.com/tx/0xe55d302e4bdb56edf26136257b2379f096866c27c28d14e59890d15ad510cd91)

### Interactive Live Proof Capabilities on `https://oblivionpool.vercel.app` (Zero Wallet Required)
1. **Live On-Chain MEV Forensic Diff (`/api/bsc/mev-forensics`):** Pulls raw BSC Testnet BUY vs SELL receipts live via JSON-RPC — proving `0` ERC-7984 transfer events emitted, identical calldata length & selector, `0.0037%` (12 gas) claim side-channel delta, and `50.0%` random coin-flip MEV classifier accuracy.
2. **1-Click Live Blind Order & KMS Settlement Engine (`/api/bsc/blind-order` & `/api/bsc/settle-demo`):** Judges can submit real TFHE-encrypted blind orders AND trigger an end-to-end live multi-party CoW match + Zama KMS 1-bit `publicDecrypt` + `FHE.checkSignatures` on-chain finalization, opening the next batch synced with **Chainlink BNB/USD BSC Testnet (`0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526`)**.
3. **Live Zama `BNB_ACL_HOST` Verification, EIP-712 `userDecrypt` & Custom Auditor Grant (`/api/bsc/acl-audit` & `/api/bsc/grant-audit`):** Verifies live `isAllowed()` permissions on `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`, runs live EIP-712 Zama KMS re-encryption of Hidden LP Inventory & Order #0 receipt, and lets any judge grant themselves a single-order compliance receipt (`Order #0 = true`, `Order #1 = false`).

---

## Why FHE Is Strictly Necessary (Why Pure ZK-SNARKs Cannot Build This)

Most privacy DEX attempts wrap a transparent AMM with a ZK shield — still leaking **trade direction (Buy vs Sell)**, **order flow imbalance**, and **LP inventory ticks** at execution time, enabling MEV sandwiching and adverse-selection LP hunting (LVR).

Pure ZK-SNARKs can only prove statements over a **single prover's private witness**. They **cannot** homomorphically aggregate mutually distrusting traders' encrypted Buy/Sell orders and net them against a **Hidden LP Reserve** without introducing a trusted centralized sequencer.

**OblivionPool v3.3** solves this from first principles on **Zama Protocol (FHEVM)** in **$O(1)$ FHE operations per order**:
1. **Zero Direction Leak (`ebool isBuy`):** Traders pre-fund multi-asset shielded vaults (`depositQuote`, `depositBase`). When calling `submitBlindOrder(encIsBuy, encBaseAmount, encLimitPrice, inputProof)`, **ZERO `ERC-7984` transfer events are emitted** — BscScan and MEV bots cannot even tell whether an order is a Buy or a Sell!
2. **Homomorphic Multi-Party CoW Netting:** Opposing encrypted orders match peer-to-peer first (`matched = FHE.min(totalBuyBase, totalSellBase)`). In our live BSC Testnet Batch #1 (10 cWBNB Buy vs 9 cWBNB Sell), **90.0% matched P2P** and the Hidden LP absorbed only `1.00 cWBNB` net residual!
3. **1-Bit Minimal Leakage Floor (`FHE.checkSignatures`):** Only **one single boolean bit** (`batchFeasible`) is threshold-decrypted by Zama KMS via `FHE.makePubliclyDecryptable(batchFeasible)` and verified on-chain via `FHE.checkSignatures` — revealing zero volume, zero imbalance size, zero imbalance side, and zero LP depth!
4. **Institutional Selective Compliance:** Four granular Zama ACL hooks (`grantOrderAuditAccess`, `grantTraderAuditAccess`, `grantBatchAnalyticsAccess`, `grantLpInventoryAuditAccess`) enable single-trade or vault-level regulator audits without sacrificing public privacy.

---

## Architecture

```mermaid
flowchart LR
    A["Trader A / B<br/>(Pre-funded Shielded Vaults)"] -->|"submitBlindOrder(ebool isBuy,<br/>euint64 size, euint64 limit)"| B["OblivionPool v3.3<br/>(BSC Testnet · Chain ID 97)"]
    L["Hidden LP Treasury<br/>(_lpInventoryQuote / Base)"] -->|"lpAddQuote / lpAddBase<br/>(ERC-7984 Encrypted)"| B
    B -->|"O(1) FHE Select/Add/Min<br/>via Zama Coprocessor"| C["Zama FHEVM Coprocessor<br/>0x24f6...Ece08"]
    C -->|"1-Bit makePubliclyDecryptable<br/>(batchFeasible ONLY)"| D["Zama KMS Relayer<br/>(Gateway Chain 10901)"]
    D -->|"456-Byte Threshold Proof<br/>FHE.checkSignatures()"| B
    B -->|"claimOrder()<br/>(Encrypted Vault Credit)"| A
    B -.->|"Selective Compliance ACL<br/>grantOrderAuditAccess()"| E["Regulator / Auditor"]
```

---

## Confidentiality Threat Model (What Stays Encrypted & Who Can Decrypt It)

| State / Signal | On-Chain Status | Authorized Decryptors | Protection Provided |
| :--- | :--- | :--- | :--- |
| Order Direction (`ebool isBuy`) | **ENCRYPTED** | Order trader + opt-in auditor (`grantOrderAuditAccess`) | Prevents MEV bots & observers from distinguishing Buys from Sells |
| Order Size & Limit Price (`euint64`) | **ENCRYPTED** | Order trader + opt-in auditor | Invalid/adverse-price/underfunded orders silently clamp to `0` (zero revert oracle) |
| Trader Shielded Vaults (`_vaultQuote`, `_vaultBase`) | **ENCRYPTED** | Vault owner + opt-in auditor (`grantTraderAuditAccess`) | Zero `ERC-7984` transfer events during blind order submission |
| Hidden LP Inventory (`_lpInventoryQuote`, `_lpInventoryBase`) | **ENCRYPTED** | `lpTreasury` (auto-refreshed on every settlement) + auditor | Prevents LP depth sniping & toxic order-flow hunting while earning `0.10%` fees |
| Batch Totals, Matched CoW Volume, Net Imbalance | **ENCRYPTED** | Pool internally; post-settlement analytics opt-in (`grantBatchAnalyticsAccess`) | Zero cross-batch directional order-flow inference |
| Batch Solvency Feasibility (`ebool feasible`) | **1-BIT PUBLIC (KMS)** | Threshold-decrypted by Zama KMS & verified via `FHE.checkSignatures` | Minimal 1-bit leakage proving Hidden LP covers residual net imbalance |

---

## Live BSC Testnet Deployment & Verified Zama KMS E2E Proof

All contracts & live Batch #1 CoW settlement transactions are verified on **BNB Smart Chain Testnet (Chain ID 97)** and recorded in [`deployments/bscTestnet.json`](deployments/bscTestnet.json):

| Component / Live Step | Address / Transaction Hash | BscScan Verification |
| :--- | :--- | :--- |
| **OblivionPool v3.3** | `0x440c567966F0a0644f67b1568cEaF07190608A08` | [View Contract](https://testnet.bscscan.com/address/0x440c567966F0a0644f67b1568cEaF07190608A08) |
| **cWBNB v3.3 (`ERC-7984`)** | `0x66D64d677297274FeD7611414e6C0F11d4B2d1D0` | [View Contract](https://testnet.bscscan.com/address/0x66D64d677297274FeD7611414e6C0F11d4B2d1D0) |
| **Zama Official `cUSDCMock`** | `0xbD875FBC6048461f703691793049Da082CeF9e78` | [View Contract](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Wrap `USDCMock -> cUSDCMock` | `0xc67da00a...a02485` | [View TX](https://testnet.bscscan.com/tx/0xc67da00a1c566f3b047412f2e5cc9c1e826231d9a80bbd3081ae1c4122a02485) |
| Seed Hidden LP (`lpAddQuote`) | `0xf4742421...e7aaa7` | [View TX](https://testnet.bscscan.com/tx/0xf4742421a75366844c6a51f633a42a0d49af7c585fd5e43dee2beb54cae7aaa7) |
| Trader A Blind Order (`ebool BUY`) | `0x2974636c...55a4a6` | [View TX](https://testnet.bscscan.com/tx/0x2974636cbf351a08d38d5539a0b945c7a0655587b89c91063db0cd1a4655a4a6) |
| Trader B Blind Order (`ebool SELL`) | `0x65cab04d...96b56c` | [View TX](https://testnet.bscscan.com/tx/0x65cab04d92cc7ef642ff5bc189521885ad4a5ca8bc3d07dc854e5f962596b56c) |
| Homomorphic CoW + 1-Bit KMS Req | `0xfad6d526...c127a3` | [View TX](https://testnet.bscscan.com/tx/0xfad6d526cb21b350936621e4f8d841828ce26d72460173cbf760c9b588c127a3) |
| **Finalize via KMS `checkSignatures`** | `0xe55d302e...510cd91` (`456-byte KMS proof`) | [View TX](https://testnet.bscscan.com/tx/0xe55d302e4bdb56edf26136257b2379f096866c27c28d14e59890d15ad510cd91) |
| Trader A & B Encrypted Claims | `0x9fd4aba3...bcef73` / `0x820363eb...4de3bd` | [TX A](https://testnet.bscscan.com/tx/0x9fd4aba3c3934483ca4552f3ba422a9b9d4ea1c9bd377227842bee8813bcef73) · [TX B](https://testnet.bscscan.com/tx/0x820363eb3a5fc3aab9c6db31f87740ae858078d535cb8cf75e66cbc8144de3bd) |

---

## Red-Team Security Audit (16 Hardened Fixes · 16/16 Adversarial FHEVM Tests PASS)

We audited `OblivionPool.sol` across 4 hostile red-team passes and verified every fix with adversarial FHEVM Hardhat tests:

1. **`[CRITICAL #1]` Overflow-Proof `euint128` Bounds Check:** Enforces `rawBase <= MAX_ORDER_BASE` and `wideQuote <= MAX_ORDER_QUOTE` in `euint128` BEFORE casting to `euint64`, eliminating silent `mod 2^64` wraparound theft.
2. **`[CRITICAL #2]` Dedicated `lpTreasury` & Full Principal + Fee Withdrawal:** Auto-refreshes `FHE.allow(_lpInventory*, lpTreasury)` on every settlement + two-step `proposeLpTreasury` / `acceptLpTreasury` handover.
3. **`[CRITICAL #7]` Concurrent Pending-Batch LP Solvency Lock:** Enforces `activePendingBatches == 0` in `requestBatchSettlement` and `openNextBatch` so overlapping KMS batches can never double-spend or underflow Hidden LP Inventory.
4. **`[CRITICAL #9]` LP-Controlled Oracle Price Collar (`setLpPriceCollar`):** Enforces `lpMinOraclePrice <= newOraclePrice <= lpMaxOraclePrice` (default `[75%, 125%]`, adjustable ONLY by `lpTreasury`), making unilateral `owner()` LP rug-pull via extreme prices mathematically impossible.
5. **`[HIGH #3]` Trustless KMS Liveness Escape Hatch:** `emergencyRefundExpiredBatch(batchId)` lets anyone unlock trader collateral & LP withdrawals if Zama KMS delays past `KMS_TIMEOUT = 1 hour`.
6. **`[HIGH #4]` Encrypted Limit Price Slippage Guard:** Homomorphically verifies `limit >= oracle` (Buy) or `limit <= oracle` (Sell) on encrypted `externalEuint64 encLimitPrice`, clamping adverse fills silently to `0` with zero direction leak.
7. **`[HIGH #8]` Empty Expired Batch Rollover:** `openNextBatch()` cleanly closes expired `0-order` batches so the pool can never deadlock.
8. **`[HIGH #10]` Per-Trader Batch Rate Cap (`MAX_ORDERS_PER_TRADER_PER_BATCH = 4`):** Prevents a single 0-collateral spammer from filling all 32 batch slots and starving honest counterparties.
9. **`[HIGH #11]` Constant-HCU Dust Floor (`MIN_ORDER_QUOTE = 10,000` / `$0.01 cUSDC`):** Replaces `FHE.gt(safeQuoteMid, 0)` with `FHE.ge(safeQuoteMid, MIN_ORDER_QUOTE)` — **0 extra HCU depth** while eliminating both sub-dollar floor-to-zero drain and zero-fee dust.
10. **`[MEDIUM #5]` Zero-Wei-Drift Exact Quote Accounting:** Independent `totalBuyQuoteMid` / `totalSellQuoteMid` tracking preserves 0-wei solvency conservation even at prime/odd prices (`$333.333333`).
11. **`[MEDIUM #6]` Per-Order Selective Compliance Receipt:** `grantOrderAuditAccess(batchId, orderIndex, auditor)` enables single-trade disclosure via Zama ACL while strictly rejecting burn/zero auditor addresses.
12. **`[MEDIUM #12]` Live ACL Isolation & Auto-Recovery APIs:** Hidden LP Inventory decrypt strictly requires LP auth token while verified Batch #1 Order #0 decrypt & single-order auditor grant work live with zero wallet required.
13. **`[HIGH #13–#16]` Direct Chainlink Pricing (`0%` Owner Discretion), Direction-Blind Analytics (`totalFeeQuote` Only) & Immediate LP Handover Re-Randomization:** `openNextBatch()` derives `oraclePrice` directly from on-chain Chainlink `feedScaled` (killing `±2%` ping-pong drain), `grantBatchAnalyticsAccess()` enforces `MIN_ANALYTICS_K = 4` and unlocks ONLY direction-blind `totalFeeQuote`, and `acceptLpTreasury()` re-randomizes LP handles via `FHE.add(x, 0)`.

---

## Quickstart & Independent Verification

### 1. Run All 16 Adversarial FHEVM Smart Contract Tests
```bash
cd contracts
npm install
npx hardhat test
```

### 2. Independently Audit Live BSC Testnet State (Zero Private Keys Required)
```bash
node scripts/verify-live-bsc.mjs
```

### 3. Run the Web App Locally
```bash
cd web
npm install
npm run dev
```
