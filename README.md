# OblivionPool v2.1 — Encrypted-Direction CoW Dark Pool & Hidden LP Engine on BNB Chain

> **BNB Chain Privacy Hackathon — Track Zama (`FHEVM + OpenZeppelin ERC-7984`)**  
> Multi-party Homomorphic CoW (Coincidence of Wants) Netting Dark Pool & Hidden LP Inventory Engine live on **BNB Smart Chain Testnet (Chain ID 97)**, natively paired with Zama's official **`cUSDCMock` (`ERC-7984`)** and **Exact-Match Source Verified on Sourcify & BscScan**.

[![CI](https://github.com/PhucPM89/oblivionpool/actions/workflows/ci.yml/badge.svg)](https://github.com/PhucPM89/oblivionpool/actions/workflows/ci.yml)

- **Live Web App (Vercel):** https://oblivionpool.vercel.app
- **OblivionPool v2.0 (BSC Testnet · Exact-Match Verified):** [`0x4c693C46B29E162569460185FA2e719Fd78F6BEf`](https://testnet.bscscan.com/address/0x4c693C46B29E162569460185FA2e719Fd78F6BEf) · [Sourcify Exact Match](https://repo.sourcify.dev/97/0x4c693C46B29E162569460185FA2e719Fd78F6BEf)
- **cWBNB (`ERC-7984` · Exact-Match Verified):** [`0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f`](https://testnet.bscscan.com/address/0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f) · [Sourcify Exact Match](https://repo.sourcify.dev/97/0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f)
- **Zama Official `cUSDCMock` (`ERC-7984`):** [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)
- **Zama KMS 1-Bit Finalization Proof (Batch #1):** [`0xd2947a66f5c57e8bd899cfb9501074e9ffed0c8dafbf39f123f7e3c95f367a7e`](https://testnet.bscscan.com/tx/0xd2947a66f5c57e8bd899cfb9501074e9ffed0c8dafbf39f123f7e3c95f367a7e)

### Interactive Live Proof Capabilities on `https://oblivionpool.vercel.app` (Zero Wallet Required)
1. **Live On-Chain MEV Forensic Diff (`/api/bsc/mev-forensics`):** Pulls raw BSC Testnet BUY vs SELL receipts live via JSON-RPC — proving `0` ERC-7984 transfer events emitted, identical calldata length & selector, `0.0037%` (12 gas) claim side-channel delta, and `50.0%` random coin-flip MEV classifier accuracy.
2. **1-Click Live Blind Order & KMS Settlement Engine (`/api/bsc/blind-order` & `/api/bsc/settle-demo`):** Judges can submit real TFHE-encrypted blind orders AND trigger an end-to-end live multi-party CoW match + Zama KMS 1-bit `publicDecrypt` + `FHE.checkSignatures` on-chain finalization, opening the next batch synced with **Chainlink BNB/USD BSC Testnet (`0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526`)**.
3. **Live Zama `BNB_ACL_HOST` Verification, EIP-712 `userDecrypt` & Custom Auditor Grant (`/api/bsc/acl-audit` & `/api/bsc/grant-audit`):** Verifies live `isAllowed()` permissions on `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`, runs live EIP-712 Zama KMS re-encryption of Hidden LP Inventory & Order #0 receipt, and lets any judge grant themselves a single-order compliance receipt (`Order #0 = true`, `Order #1 = false`).

---

## Why FHE Is Strictly Necessary (Why Pure ZK-SNARKs Cannot Build This)

Most privacy DEX attempts wrap a transparent AMM with a ZK shield — still leaking **trade direction (Buy vs Sell)**, **order flow imbalance**, and **LP inventory ticks** at execution time, enabling MEV sandwiching and adverse-selection LP hunting (LVR).

Pure ZK-SNARKs can only prove statements over a **single prover's private witness**. They **cannot** homomorphically aggregate mutually distrusting traders' encrypted Buy/Sell orders and net them against a **Hidden LP Reserve** without introducing a trusted centralized sequencer.

**OblivionPool v2.0** solves this from first principles on **Zama Protocol (FHEVM)** in **$O(1)$ FHE operations per order**:
1. **Zero Direction Leak (`ebool isBuy`):** Traders pre-fund multi-asset shielded vaults (`depositQuote`, `depositBase`). When calling `submitBlindOrder(encIsBuy, encBaseAmount, encLimitPrice, inputProof)`, **ZERO `ERC-7984` transfer events are emitted** — BscScan and MEV bots cannot even tell whether an order is a Buy or a Sell!
2. **Homomorphic Multi-Party CoW Netting:** Opposing encrypted orders match peer-to-peer first (`matched = FHE.min(totalBuyBase, totalSellBase)`). In our live BSC Testnet Batch #1 (10 cWBNB Buy vs 9 cWBNB Sell), **90.0% matched P2P** and the Hidden LP absorbed only `1.00 cWBNB` net residual!
3. **1-Bit Minimal Leakage Floor (`FHE.checkSignatures`):** Only **one single boolean bit** (`batchFeasible`) is threshold-decrypted by Zama KMS via `FHE.makePubliclyDecryptable(batchFeasible)` and verified on-chain via `FHE.checkSignatures` — revealing zero volume, zero imbalance size, zero imbalance side, and zero LP depth!
4. **Institutional Selective Compliance:** Four granular Zama ACL hooks (`grantOrderAuditAccess`, `grantTraderAuditAccess`, `grantBatchAnalyticsAccess`, `grantLpInventoryAuditAccess`) enable single-trade or vault-level regulator audits without sacrificing public privacy.

---

## Architecture

```mermaid
flowchart LR
    A["Trader A / B<br/>(Pre-funded Shielded Vaults)"] -->|"submitBlindOrder(ebool isBuy,<br/>euint64 size, euint64 limit)"| B["OblivionPool v2.0<br/>(BSC Testnet · Chain ID 97)"]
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
| **OblivionPool v2.0** | `0x4c693C46B29E162569460185FA2e719Fd78F6BEf` | [View Contract](https://testnet.bscscan.com/address/0x4c693C46B29E162569460185FA2e719Fd78F6BEf) |
| **cWBNB (`ERC-7984`)** | `0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f` | [View Contract](https://testnet.bscscan.com/address/0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f) |
| **Zama Official `cUSDCMock`** | `0xbD875FBC6048461f703691793049Da082CeF9e78` | [View Contract](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Wrap `USDCMock -> cUSDCMock` | `0x47682660...49bf6f` | [View TX](https://testnet.bscscan.com/tx/0x476826608b07682dfd6dd3f2962016960ee7a345a4c053e93c96a90c1449bf6f) |
| Seed Hidden LP (`lpAddQuote`) | `0x52d7e5f1...39b9e` | [View TX](https://testnet.bscscan.com/tx/0x52d7e5f1021d2e313fbf5b883660926cba93ae4ed016c33f09917eede0939b9e) |
| Trader A Blind Order (`ebool BUY`) | `0xa810a8b7...fced8b` (`1,555,935 gas`) | [View TX](https://testnet.bscscan.com/tx/0xa810a8b7c3874f1272b476fc2ae593a74b2f113fbebeac457f49c1bda8fced8b) |
| Trader B Blind Order (`ebool SELL`) | `0x4d516ac8...218b2` (`1,563,935 gas`) | [View TX](https://testnet.bscscan.com/tx/0x4d516ac86e2ee355e51f856e5467c8447ad90049d006bbe6b7d83c29cff218b2) |
| Homomorphic CoW + 1-Bit KMS Req | `0x5cce56ef...737c9` | [View TX](https://testnet.bscscan.com/tx/0x5cce56ef98f5bf0877984819fad53babf2f2a2f311a7fd915877e760c68737c9) |
| **Finalize via KMS `checkSignatures`** | `0xd2947a66...367a7e` (`456-byte KMS proof`) | [View TX](https://testnet.bscscan.com/tx/0xd2947a66f5c57e8bd899cfb9501074e9ffed0c8dafbf39f123f7e3c95f367a7e) |
| Trader A & B Encrypted Claims | `0xf6682c29...ef3136` / `0x56c11119...4dea23` | [TX A](https://testnet.bscscan.com/tx/0xf6682c297400266e9c3b658ade953a90baa6bb434970e9fd56288b3766ef3136) · [TX B](https://testnet.bscscan.com/tx/0x56c111190352962c0f5e716e7512becca19e50a43845cebcb2514da3d74dea23) |

---

## Pre-Deployment Security Audit (8 Hardened Fixes · 7/7 Adversarial Tests PASS)

Before deploying to BSC Testnet, we audited `OblivionPool.sol` across 2 ruthless security passes and verified every fix with adversarial Hardhat tests:

1. **`[CRITICAL #1]` Overflow-Proof `euint128` Bounds Check:** Enforces `rawBase <= MAX_ORDER_BASE` and `wideQuote <= MAX_ORDER_QUOTE` in `euint128` BEFORE casting to `euint64`, eliminating silent `mod 2^64` wraparound theft.
2. **`[CRITICAL #2]` Dedicated `lpTreasury` & Full Principal + Fee Withdrawal:** Auto-refreshes `FHE.allow(_lpInventory*, lpTreasury)` on every settlement so LPs withdraw 100% of principal, swap proceeds, and `totalFeeQuote` with zero trapped funds.
3. **`[CRITICAL #7]` Concurrent Pending-Batch LP Solvency Lock:** Enforces `activePendingBatches == 0` in `requestBatchSettlement` and `openNextBatch` so overlapping KMS batches can never double-spend or underflow Hidden LP Inventory.
4. **`[HIGH #3]` Trustless KMS Liveness Escape Hatch:** `emergencyRefundExpiredBatch(batchId)` lets anyone unlock trader collateral & LP withdrawals if Zama KMS delays past `KMS_TIMEOUT = 1 hour`.
5. **`[HIGH #4]` Encrypted Limit Price Slippage Guard:** Homomorphically verifies `limit >= oracle` (Buy) or `limit <= oracle` (Sell) on encrypted `externalEuint64 encLimitPrice`, clamping adverse fills silently to `0` with zero direction leak.
6. **`[HIGH #8]` Empty Expired Batch Rollover:** `openNextBatch()` cleanly closes expired `0-order` batches so the pool can never deadlock.
7. **`[MEDIUM #5]` Zero-Wei-Drift Exact Quote Accounting:** Independent `totalBuyQuoteMid` / `totalSellQuoteMid` tracking preserves 0-wei solvency conservation even at prime/odd prices (`$333.333333`).
8. **`[MEDIUM #6]` Per-Order Selective Compliance Receipt:** `grantOrderAuditAccess(batchId, orderIndex, auditor)` enables single-trade disclosure via Zama ACL.

---

## Quickstart & Independent Verification

### 1. Run All 7 Adversarial FHEVM Smart Contract Tests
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
