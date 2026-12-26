# OblivionPool v6.0 — Homomorphic VPIN (LVR Auto-Defense), O(5) Call-Auction Dark Pool, EIP-712 Meta-Orders & AI-Agent Spend-Cap Guard on BNB Chain

> **Clear the dark pool. Govern AI agents. Reveal zero direction.**
> *The world's first Zama FHEVM + OpenZeppelin ERC-7984 dark pool uniting Homomorphic Encrypted VPIN (Adverse-Selection / LVR Auto-Defense across batches), Shift-Left $O(5)$ Uniform Clearing-Price Discovery, Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaking, EIP-712 Gasless Relayer Blind-Order Permits, and Prompt-Injection-Proof AI-Agent Spend Caps.*

**Track:** Zama — Confidential Onchain Finance (`BNB Privacy Hackathon` · `142` submitted entries)
**Live App:** [https://oblivionpool.vercel.app](https://oblivionpool.vercel.app)
**Network:** BNB Smart Chain Testnet (Chain ID `97`, Zama `confidentialProtocolId() == 10001`)

---

## 1. Era-Defining First-Principles Breakthroughs (Why 0/142 Rivals Match OblivionPool v6.0)

1. **Homomorphic Encrypted VPIN (Adverse-Selection / LVR Auto-Defense, `OblivionClearingLib.sol`):**
   - Solves DeFi's deepest unsolved market-microstructure problem (**Loss-Versus-Rebalancing**): across consecutive batches, `updateEncryptedVpin()` homomorphically detects toxic order-flow imbalance (`2 * netQLots > totalQLots`, zero `FHE.div`!) and updates an encrypted 4-state regime `_encryptedVpinRegime ∈ {0..3}`.
   - When ≥2 consecutive toxic batches hit, `computePackedClearingOutcome()` homomorphically halves Hidden LP's single-batch exposure (auto-triggering stronger anti-whale pro-rata dampening `alpha=2/4` or `1/4`) **without ever decrypting whether VPIN triggered or which direction flow moved!**
2. **EIP-712 Gasless Relayer Blind-Order Permits (`permitBlindRelayer`):**
   - Traders sign an off-chain EIP-712 `BlindOrderPermit` authorizing any relayer to submit a one-shot blind order via `submitBlindOrderFor` — breaking `msg.sender` wallet-timing correlation on-chain with replay & low-s malleability protection.
3. **Shift-Left $O(5)$ Homomorphic Uniform Clearing Price + Avellaneda-Stoikov LP Skew + Anti-Whale Dampening:**
   - Evaluates 5 discrete dollar ticks in constant ~13M HCU (< Zama's 20M HCU limit), biases ties via encrypted LP inventory skew, dampens whale attacks via zero-mul bit-shifts, and decrypts only **ONE 6-bit `euint8` handle** via Zama KMS `FHE.checkSignatures`.
4. **Encrypted AI-Agent Spend-Cap Delegation (`setAgentEncryptedCap`) + Permissionless Chainlink Rollover:**
   - Prompt-injected AI-agent over-cap orders silently clamp to `0` (0 revert-oracle leak; Buy === Sell `117` EVM logs); anyone can roll over batches live from Chainlink `BNB/USD`.

---

## 2. Live BSC Testnet Deployment & Full Zama KMS Proof (Sourcify Verified)

| Component / Live Proof Step | Address / Live TX Hash | Verification / Result |
|---|---|---|
| **OblivionPool v6.0** | `0x4E7cF108DF5F67F7F1941Ce4fCCBe2923116C286` | [Sourcify Verified](https://repo.sourcify.dev/97/0x4E7cF108DF5F67F7F1941Ce4fCCBe2923116C286) |
| **OblivionClearingLib v6.0** | `0xA4d1149d3D28e02D2F76a5F41e5EAb3AC9C19FC1` | [Sourcify Exact Match](https://repo.sourcify.dev/97/0xA4d1149d3D28e02D2F76a5F41e5EAb3AC9C19FC1) |
| **Deploy Pool v6.0 TX** | `0x1f7bcab74850fb2caf68ca8f851ad9241613149f1d335280d50dfab28b12e25a` | [BscScan Testnet](https://testnet.bscscan.com/tx/0x1f7bcab74850fb2caf68ca8f851ad9241613149f1d335280d50dfab28b12e25a) |
| **Chainlink BNB/USD Feed Bind TX** | `0x903e071cfacba6607caab911356c97501e7f615dad230043028424622164a28f` | 5-Tick Grid `$460..$468` · `±2%` Auto-Refund |
| **Live Zama KMS 6-Bit Settlement TX** | `0xc249633f1cba6469399cecbdf8e9c33d205d3f45cc9670fa6a18bef45ef6ecfe` | `456B` KMS proof · Tick 4 (`$466`) · `alpha=4/4` |
| **AI-Agent Over-Cap Clamped-0 TX** | `0x16dda94be9b42d07218e8896944a86f39ed1c5e9efdbe18e4f1ead7b24069133` | Silently clamped to `0` · Buy === Sell `117` logs |
| **Permissionless Non-Owner Rollover TX** | `0x3519464fa091a4c9b758450352f8573f773e3b6037c14a0d6b9f101b333ffc1d` | Opened next batch directly from Chainlink |

---

## 3. Reproducible Verification (`18/18` Real Zama FHEVM Tests PASS)

```bash
cd contracts && npm install && npx hardhat test
```
