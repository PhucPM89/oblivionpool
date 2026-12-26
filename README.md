# OblivionPool v5.0 — Encrypted Uniform Call-Auction Dark Pool, Avellaneda-Stoikov Hidden LP & AI-Agent Spend-Cap Guard on BNB Chain

> **Trade the dark pool. Discover the clearing price. Govern AI agents homomorphically. Reveal zero direction.**
> *The only Zama FHEVM + OpenZeppelin ERC-7984 Uniform Clearing-Price Call-Auction Dark Pool on BNB Chain uniting Shift-Left $O(5)$ 5-Tick Clearing Price Discovery, Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaking, Branchless Anti-Whale Pro-Rata Dampening, Homomorphic AI-Agent Spend-Cap Delegation, and 100% Permissionless Chainlink Batch Rollover.*

**Track:** Zama — Confidential Onchain Finance (`BNB Privacy Hackathon` · `142` submitted entries)
**Live App:** [https://oblivionpool.vercel.app](https://oblivionpool.vercel.app)
**Network:** BNB Smart Chain Testnet (Chain ID `97`, Zama `confidentialProtocolId() == 10001`)

---

## 1. First-Principles Breakthroughs (Why 0/142 Rivals Match OblivionPool v5.0)

In a full empirical census of all **142** Zama track entries, top rivals specialize in a single silo: `ENVEL` builds 1-sided sealed auctions, `QuietDesk` builds 1-to-1 OTC midpoint swaps, `AgentPerp` builds perp markets, and `CipherVault` builds standalone AI spend governors. **OblivionPool v5.0** unifies all of them into a single **single-contract (< 24 KB), 0-wei-drift, KMS-verified** homomorphic dark pool:

1. **Shift-Left $O(5)$ Homomorphic Uniform Clearing-Price Call Auction (`K = 5` Dollar Ticks):**
   - `submitBlindOrder()` pre-accumulates encrypted demand & supply (`euint32` lot sums) across 5 discrete dollar ticks `[p_0, p_1, p_2=Chainlink, p_3, p_4]` in `O(5)` per order.
   - `requestBatchSettlement()` evaluates all 5 ticks in **constant $O(5)$ HCU (~13M HCU, well under Zama's 20M HCU limit)** regardless of whether the batch holds 2 or 32 orders, discovering the volume-maximizing uniform clearing price with automatic buyer price-improvement refunds.
2. **Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaker (Live-Proven on BSC Testnet!):**
   - Computes Hidden LP's encrypted inventory imbalance (`lpBaseCapQ > lpQuoteCapQ`) homomorphically and biases equal-volume ties via `(clearedQVol << 3) + skewBonus` to mean-revert LP inventory toward 50/50 — **without ever decrypting LP balances**.
3. **Branchless Anti-Whale Heavy-Side Pro-Rata Dampening (`alpha ∈ {4/4, 2/4, 1/4}`):**
   - Kills 1-whale full-batch refund DoS using zero `FHE.mul` / zero `FHE.div` inside the tick loop. Only ONE single **6-bit `euint8` handle** `(clearingTick << 3) | heavyScaleQuart` decrypts via Zama KMS `FHE.checkSignatures`.
4. **Encrypted AI-Agent Spend-Cap Delegation (`setAgentEncryptedCap` + `submitBlindOrderFor`):**
   - Treasuries delegate trading to autonomous AI agents with encrypted per-batch quote/base spend caps (`euint64`). Prompt-injected over-cap orders **silently clamp to 0** with zero revert-oracle leak!
5. **100% Permissionless Chainlink Batch Rollover & Constant Event-Log Side-Channel Invariance:**
   - Once Chainlink `BNB/USD` is bound, **anyone** (zero owner dependency) can open the next batch via `openNextBatch(0, duration)` derived directly from live Chainlink spot. Buy and Sell blind orders emit **identical 117 EVM logs** on live BSC Testnet!

---

## 2. Live BSC Testnet Deployment & Full Zama KMS Threshold-Decrypted Batch Proof (Sourcify `exact_match`)

| Component / Live Proof Step | Address / Live TX Hash | Verification / Live Result |
|---|---|---|
| **OblivionPool v5.0** | `0x11A555230fe2B857b029EfEE2d3FD956E4c4311A` | [Sourcify Exact Match](https://repo.sourcify.dev/97/0x11A555230fe2B857b029EfEE2d3FD956E4c4311A) |
| **Deploy TX (v5.0)** | `0x9ca461086ef62727b29c824b8b0dfdec5d0f76cb1a802c5934c5387b3be6f8b8` | [BscScan Testnet](https://testnet.bscscan.com/tx/0x9ca461086ef62727b29c824b8b0dfdec5d0f76cb1a802c5934c5387b3be6f8b8) |
| **Chainlink BNB/USD Feed Bind TX** | `0x1ba457e6d9a6d9512287405d99c9b66eac675c037e8f4d6aae08b11d87e33bd2` | `±2.00%` deviation auto-refund bound |
| **AI-Agent Encrypted Spend Cap TX** | `0x5f8d4717f3040e122bcbc6d73cda2d482ac12f8a704e643c34f6a91e31d881f7` | Cap `1,000 cUSDC / 1 cWBNB` per batch |
| **Blind Order A (Encrypted BUY 10 cWBNB)** | `0x83d6d46cc621b8ba02e5dfad115a573441e3e936ad29eb95ee87723c3c7e2068` | `117` EVM logs (identical to Sell!) |
| **Blind Order B (Encrypted SELL 9 cWBNB)** | `0x0b15e5b8da68ba319525a510d6debecc7d1b5b2ca8d7a9cdd407b6d34972cda0` | `117` EVM logs (identical to Buy!) |
| **Prompt-Injected AI-Agent Over-Cap Order** | `0x16dda94be9b42d07218e8896944a86f39ed1c5e9efdbe18e4f1ead7b24069133` | Silently clamped to `0` (0 revert leak!) |
| **O(5) Homomorphic Clearing Request TX** | `0x01d583e7ad1cf2209bbbabaf842bb8917028b4d0e06885dea73b8edc62743cd2` | Packed 6-bit handle `0x0c9596d8...610200` |
| **Zama KMS Threshold `finalizeBatchSettlement`** | `0xc249633f1cba6469399cecbdf8e9c33d205d3f45cc9670fa6a18bef45ef6ecfe` | `456B` KMS proof · Tick 4 (`$466`) · `alpha=4/4` |
| **Permissionless Non-Owner Chainlink Rollover** | `0x3519464fa091a4c9b758450352f8573f773e3b6037c14a0d6b9f101b333ffc1d` | Opened Batch #2 live from Chainlink spot! |
| **Zama Official `cUSDCMock` (ERC-7984)** | `0xbD875FBC6048461f703691793049Da082CeF9e78` | Official Zama BSC Testnet Registry |
| **Confidential WBNB (`cWBNB`, ERC-7984)** | `0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840` | [Sourcify Exact Match](https://repo.sourcify.dev/97/0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840) |

---

## 3. Reproducible Verification (`16/16` Real Zama FHEVM Red-Team Tests PASS)

```bash
cd contracts
npm install
npx hardhat test
```
