export const ZAMA_BSC_CONFIG = {
  chainId: 97,
  gatewayChainId: 10901,
  networkName: "BNB Smart Chain Testnet",
  rpcUrl: process.env.BSC_TESTNET_RPC || "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
  explorerUrl: "https://testnet.bscscan.com",
  relayerUrl: "https://relayer.testnet.zama.org",
  aclContractAddress: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
  coprocessorAddress: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
  kmsContractAddress: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
  inputVerifierContractAddress: "0xDd378841F0125656b97818d9d371e1027Df4c424",
  verifyingContractAddressDecryption: "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478",
  verifyingContractAddressInputVerification: "0x483b9dE06E4E4C7D35CCf5837A1668487406D955",
  contracts: {
    usdcMock: "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC",
    cQuote_cUSDCMock: "0xbD875FBC6048461f703691793049Da082CeF9e78",
    cBase_cWBNB: "0xfF6Bb51009f4Fbe5C503f1540cb8Cd4Da5D4D29f",
    oblivionPool: "0x4c693C46B29E162569460185FA2e719Fd78F6BEf",
  },
  deployTxs: {
    cWBNB: "0x1abfc53c81b8b12cbda4312d14aa4e7fe67c84130a77f434e99dc880f5770a95",
    oblivionPool: "0x90e65433f46f5fd7456df60ec99bb0c2abc7b4d5da657eca2721ee10018958ed",
  },
  verifiedBatch1Proof: {
    wrapCusdcA: "0x476826608b07682dfd6dd3f2962016960ee7a345a4c053e93c96a90c1449bf6f",
    lpAddQuote: "0x52d7e5f1021d2e313fbf5b883660926cba93ae4ed016c33f09917eede0939b9e",
    submitBlindOrderA: "0xa810a8b7c3874f1272b476fc2ae593a74b2f113fbebeac457f49c1bda8fced8b",
    submitBlindOrderB: "0x4d516ac86e2ee355e51f856e5467c8447ad90049d006bbe6b7d83c29cff218b2",
    requestBatchSettlement: "0x5cce56ef98f5bf0877984819fad53babf2f2a2f311a7fd915877e760c68737c9",
    finalizeBatchSettlement: "0xd2947a66f5c57e8bd899cfb9501074e9ffed0c8dafbf39f123f7e3c95f367a7e",
    claimOrderA: "0xf6682c297400266e9c3b658ade953a90baa6bb434970e9fd56288b3766ef3136",
    claimOrderB: "0x56c111190352962c0f5e716e7512becca19e50a43845cebcb2514da3d74dea23",
    openBatch2: "0x004726b61cf293beedf076a9a51ac897daca187b763a0be9c48ce8696bb1a43f",
  },
} as const;

export const POOL_ABI = [
  "function currentBatchId() view returns (uint256)",
  "function feeBps() view returns (uint64)",
  "function cQuote() view returns (address)",
  "function cBase() view returns (address)",
  "function lpTreasury() view returns (address)",
  "function owner() view returns (address)",
  "function activePendingBatches() view returns (uint256)",
  "function MAX_ORDERS_PER_BATCH() view returns (uint32)",
  "function KMS_TIMEOUT() view returns (uint64)",
  "function getBatchMeta(uint256 batchId) view returns (uint64 oraclePrice, uint64 openedAt, uint64 closesAt, uint64 settlementRequestedAt, uint32 orderCount, uint8 state, bytes32 feasibleHandle)",
  "function getLpInventoryHandles() view returns (bytes32 invQuote, bytes32 invBase)",
  "function getVaultBalances(address user) view returns (bytes32 quoteBal, bytes32 baseBal)",
  "function getBatchEncryptedAnalytics(uint256 batchId) view returns (bytes32 matchedBase, bytes32 netBaseImbalance, bytes32 totalFeeQuote)",
  "function getOrderMeta(uint256 batchId, uint256 orderIndex) view returns (address trader, bytes32 isBuy, bytes32 effectiveBase, bytes32 quoteAtMid, bytes32 feeQuote, bool claimed)",
  "function submitBlindOrder(bytes32 encIsBuy, bytes32 encBaseAmount, bytes32 encLimitPrice, bytes inputProof) returns (uint256 batchId, uint256 orderIndex)",
  "function requestBatchSettlement(uint256 batchId) returns (bytes32 feasibleHandle)",
  "function finalizeBatchSettlement(uint256 batchId, bool feasibleCleartext, bytes decryptionProof)",
  "function claimOrder(uint256 batchId, uint256 orderIndex)",
  "function openNextBatch(uint64 newOraclePrice, uint64 durationSeconds) returns (uint256)",
  "function depositQuote(bytes32 encAmount, bytes inputProof) returns (bytes32)",
  "function depositBase(bytes32 encAmount, bytes inputProof) returns (bytes32)",
  "function grantOrderAuditAccess(uint256 batchId, uint256 orderIndex, address auditor)",
  "function grantTraderAuditAccess(address auditor)",
] as const;

export const STATE_LABELS = ["None", "Open", "PendingDecryption", "Settled", "Refunded"] as const;

export function shortHex(hex: string, left = 8, right = 6): string {
  if (!hex || hex.length <= left + right + 2) return hex;
  return `${hex.slice(0, left)}…${hex.slice(-right)}`;
}

export function bscTxUrl(hash: string): string {
  return `${ZAMA_BSC_CONFIG.explorerUrl}/tx/${hash}`;
}

export function bscAddrUrl(addr: string): string {
  return `${ZAMA_BSC_CONFIG.explorerUrl}/address/${addr}`;
}
