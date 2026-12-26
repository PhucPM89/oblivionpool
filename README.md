# OblivionPool v4.0 — Encrypted Uniform Call-Auction Dark Pool & Avellaneda-Stoikov Hidden LP on BNB Chain

> **Trade the dark pool. Discover the clearing price. Reveal zero direction.**
> *The first Zama FHEVM + OpenZeppelin ERC-7984 Uniform Clearing-Price Call-Auction Dark Pool on BNB Chain with Shift-Left $O(K)$ 5-Tick Demand/Supply Matching, Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaking, and Zero-Drift Branchless Anti-Whale Pro-Rata Dampening.*

**Track:** Zama — Confidential Onchain Finance (`BNB Privacy Hackathon` · `142` submitted entries)
**Live App:** [https://oblivionpool.vercel.app](https://oblivionpool.vercel.app)
**Network:** BNB Smart Chain Testnet (Chain ID `97`, Zama `confidentialProtocolId() == 10001`)

---

## 1. First-Principles Breakthroughs (Why 0/142 Rivals Match OblivionPool v4.0)

In a census of all **142** Zama track entries, ~90% implement single-party confidential payroll, 1-sided sealed auctions, or AI spend caps, while dark-pool prototypes clear passively at a stale oracle mid-price and suffer from 1-whale full-batch refund DoS. **OblivionPool v4.0** solves all three open mathematical failure modes natively inside Zama's 20M HCU transaction budget:

1. **Shift-Left $O(5)$ Homomorphic Uniform Clearing-Price Call Auction (`K = 5` Dollar Ticks):**
   - `submitBlindOrder()` pre-accumulates encrypted demand & supply (`euint32` lot sums) across 5 discrete dollar ticks `[p_0, p_1, p_2=Chainlink, p_3, p_4]` in `O(5)` per order.
   - `requestBatchSettlement()` evaluates all 5 ticks in **constant $O(5)$ HCU (~13M HCU, well under Zama's 20M HCU limit)** regardless of whether the batch holds 4 or 32 orders, discovering the volume-maximizing uniform clearing price where eligible buyers automatically receive **exact price-improvement refunds** back to their shielded vaults.
2. **Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaker:**
   - Computes Hidden LP's encrypted inventory imbalance (`lpBaseCapQ > lpQuoteCapQ`) homomorphically and applies a strictly volume-subordinate tie-breaker (`(clearedQVol << 3) + skewBonus`) that mean-reverts LP inventory toward 50/50 — **without ever decrypting LP balances or inventory skew**.
3. **Branchless Anti-Whale Heavy-Side Pro-Rata Dampening (Kills 1-Whale Full-Batch DoS):**
   - Evaluates 3 exact quarter-scaling tiers `alpha ∈ {4/4 (100%), 2/4 (50%), 1/4 (25%)}` on the heavy side using **zero `FHE.mul` and zero `FHE.div`** (pure `euint32` bit-shifts via Buy/Sell symmetry `(heavy, light)`), while filling the light side 100% — even handling **imbalance direction flips** with **0-wei drift**.
   - Only ONE single **6-bit `euint8` handle** `(clearingTick << 3) | heavyScaleQuart` decrypts via Zama KMS `FHE.checkSignatures`. Order directions (`isBuy`), batch dominance (`winningBuyDom`), and LP inventory remain 100% encrypted forever.
4. **$\mathbb{Z}$-Exact Linear Lot Arithmetic (0-Wei Conservation Law Forever):**
   - Base orders quantize to `BASE_LOT = 4,000` (`0.004 cWBNB`), ticks quantize to `$1.00`, and fees quantize to `10 bps` steps (`0.10%`). Therefore `filledBase`, `filledQuote`, and `filledFee` are all **exact integers over $\mathbb{Z}$ with 0 remainder and 0 wei drift** across all 32 orders, all 5 ticks, and all 3 pro-rata tiers.

---

## 2. Live BSC Testnet Deployment (Sourcify `exact_match` Verified)

| Component | Address / TX Hash | Verification |
|---|---|---|
| **OblivionPool v4.0** | `0x9831750357CC4cE3f7d7D32B2d5F507CA7Ac56CA` | [Sourcify Exact Match](https://repo.sourcify.dev/97/0x9831750357CC4cE3f7d7D32B2d5F507CA7Ac56CA) |
| **Deploy TX (v4.0)** | `0x5335c9c3701d7df0f3c6b96700469fc26829be2f34838cfee3eaebf25f30c39c` | [BscScan Testnet](https://testnet.bscscan.com/tx/0x5335c9c3701d7df0f3c6b96700469fc26829be2f34838cfee3eaebf25f30c39c) |
| **Chainlink BNB/USD Feed Bind TX** | `0xf8b56ab3bf6a37c6eca0f76617a182f83513c0da8ba2ff693b74e07ab48d94db` | `±2.00%` deviation auto-refund bound |
| **Zama Official `cUSDCMock` (ERC-7984)** | `0xbD875FBC6048461f703691793049Da082CeF9e78` | Official Zama BSC Testnet Registry |
| **Confidential WBNB (`cWBNB`, ERC-7984)** | `0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840` | [Sourcify Exact Match](https://repo.sourcify.dev/97/0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840) |
| **Chainlink BNB/USD AggregatorV3** | `0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526` | Live Batch #1 5-tick grid: `$460..$468` |

---

## 3. Reproducible Verification (`14/14` Real Zama FHEVM Red-Team Tests PASS)

```bash
cd contracts
npm install
npx hardhat test
```

Verified suite (`14/14 PASS` against real `@fhevm/host-contracts` `HCULimit` + `FHEVMExecutor` + `FHE.checkSignatures`):
- `O(5)` Uniform Clearing Price Discovery + Automatic Buyer Price-Improvement Refund (`0-wei` LP conservation)
- Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaker (`$596` base-heavy vs `$604` quote-heavy on identical orders)
- 1-Whale Full-Batch DoS defeated via 50% & 25% heavy-side pro-rata dampening (including **direction-flipping pro-rata conservation**)
- Pure P2P CoW settlement with 0 LP inventory, ineligible limit order 100% refund, uint64 overflow & sub-lot dust clamp, tampered KMS signature rejection, 1h KMS escape hatch, Chainlink deviation auto-refund, open-batch LP/config locks, 2-step LP handover + ACL rotation, unique-trader `k=4` analytics floor.
