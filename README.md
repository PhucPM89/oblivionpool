# OblivionPool v7.0 — Confidential FHE Call-Auction Dark Pool & AI-Agent Guard

> **Clear the dark pool. Govern AI agents. Reveal zero direction.**

- **Track:** Zama — Confidential Onchain Finance (BNB Privacy Hackathon)
- **Live App:** https://oblivionpool.vercel.app
- **Repository:** https://github.com/PhucPM89/oblivionpool

## Era-Defining Cryptographic Breakthroughs (v7.0)
1. **Zero-Address-Graph Stealth-Committed Blind Orders (`setOrderStealthCommitment` + `claimOrderStealth`):**
   - Breaks deposit → order → withdrawal BscScan linkability: relayers settle encrypted proceeds directly into a brand-new 0-nonce wallet's shielded vault (`keccak256(claimSecret, freshRecipient)`).
   - **Live BSC Testnet Proof:** Armed (`0xec828360...`) & stealth-claimed by relayer into 0-nonce wallet `0x49a8D5945584548E17E441a2b9fDefC9ce316100` ([`0x54cefee9...0e2d`](https://testnet.bscscan.com/tx/0x54cefee998384d0c884d496ad2f8e1279c1fa406ae7a5b205f903b5db6af0e2d)).
2. **Homomorphic VPIN Dynamic LVR Fee Escalator + Exposure Halving (`0 FHE.div`, `0-wei drift`):**
   - Tracks consecutive toxic 1-sided batches in encrypted `euint32 _encryptedVpinRegime`, dynamically scaling fee from `10 bps` up to `40 bps` (+0..+30 bps LVR surge paid to Hidden LP) while halving LP exposure at VPIN ≥ 2; unused buffer auto-refunds to buyers with exact 0-wei conservation.
3. **O(5) Homomorphic Uniform Clearing + Avellaneda-Stoikov LP Skew + 6-Bit Zama KMS Reveal:**
   - Only 6 bits (`(clearingTick << 3) | heavyScaleQuart`) decrypt via Zama KMS `FHE.checkSignatures` ([`0x3708f66c...aa41`](https://testnet.bscscan.com/tx/0x3708f66c0ce9be5f6e0dee77f5e5ebbd07b5a4503b35b3fd533df9ea1f87aa41), `$470`, `alpha=4/4`, `456 B` KMS proof); order direction (`ebool`) stays hidden forever.
4. **Encrypted AI-Agent Spend-Cap Delegation + EIP-712 Gasless Relayer Permit + Permissionless Chainlink Rollover:**
   - Prompt-injected AI-agent over-cap order silently clamped to `0` ([`0x466b7864...6db0`](https://testnet.bscscan.com/tx/0x466b78646ed1c84cd8bb0c1a183e76a6d2fc4f093e1a05a59f7a72714d6c6db0)) with identical log/direction invariance; non-owner Chainlink rollover live ([`0x3ae4897d...c078`](https://testnet.bscscan.com/tx/0x3ae4897d7b1bba3fbb4a580a138a2a37fa99b93594b253121a9afe56d629c078)).

## Live BSC Testnet Contracts (Sourcify Verified)
| Contract | Address | Verification |
|---|---|---|
| `OblivionPool v7.0` (`23,572 B`) | `0x8922CF3AC0032248cD57CE506A2c10AE7e6b9af7` | Sourcify Verified |
| `OblivionClearingLib v7.0` | `0x554729dC2d70f29d243bdc2EE070FdE600c2042a` | Sourcify `exact_match` |
| Official Zama `cUSDCMock` (ERC-7984) | `0xbD875FBC6048461f703691793049Da082CeF9e78` | Official Zama BSC Testnet |
| `cWBNB` (ERC-7984) | `0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840` | Deployed & Verified |

## Verification Suite
- **20/20 Zama FHEVM Hardhat Tests PASS** (`npx hardhat test`).
