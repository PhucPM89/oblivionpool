# AGENTS.md — OblivionPool v4.0

- **Contract:** `contracts/contracts/OblivionPool.sol` (`solc 0.8.27`, Zama FHEVM `ZamaBscConfig`, OpenZeppelin ERC-7984).
- **Live BSC Testnet (Chain 97):** `0x9831750357CC4cE3f7d7D32B2d5F507CA7Ac56CA` (Sourcify `exact_match`).
- **Test Gate:** `cd contracts && npx hardhat test` — must pass **14/14** FHEVM adversarial tests within Zama's 20M HCU tx & 5M HCU depth limits.
- **Invariants:** Never introduce `FHE.mul`/`FHE.div` inside `_evaluateTickClearing`; keep `BASE_LOT = 4_000`, dollar-grid ticks, and `FEE_BPS_STEP = 10` so base, quote, and fee conservation hold to 0 wei; never decrypt `isBuy`, `winningBuyDom`, or `lpBaseHeavy`.
