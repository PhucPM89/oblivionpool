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
    cBase_cWBNB: "0x7AAB7725a52EAd8f63AB928AdB8A5d5936f2981a",
    oblivionPool: "0x44BfC8a79181e91B28C5Be8Fb709090bA918ed5D",
  },
  deployTxs: {
    cWBNB: "0x4cc6fb6962f928ae98d40b1bd9b35e5e17bdba9ce4d0676cec55c8a1f2eeb5e4",
    oblivionPool: "0x4b991dfdb801ffe24e767ba73be9387dc33db1ad881ca4e360eada226ec3291c",
  },
  verifiedBatch1Proof: {
    wrapCusdcA: "0x91403debebe73d34ee94d953a5e2605ba1ab770a8a00e46437e74351955565cf",
    lpAddQuote: "0xe73aaa57c5c883e988ad50edb7d8293de18ff0a98db06752bf4369c4512f128c",
    submitBlindOrderA: "0x7df61489361a2ba83b8d3d876c89ee4eb1096a4dca4f0857daf313ad558b86e9",
    submitBlindOrderB: "0x3a4a296e86c665f2f40ba9d7f9a5085b836fecf6a00dd6f5203a33d8ef2ec681",
    requestBatchSettlement: "0x6d5b74896037c460ad67bad9491e666f9f71986c8a56e0c0c7804c1be209690f",
    finalizeBatchSettlement: "0x894ddefd67cb9a78544985d11b4a041cc3e76e198d90a491c1ca072527c214b4",
    claimOrderA: "0x3a571b368d1099981ec8b3e432d0c4a861f626a3316a91547594a050348eea4b",
    claimOrderB: "0x042217048dcf005471e2ce0667fa94d77f5c90f51b344812e88641e35e6fb51e",
    openBatch2: "0xaacb6b0b01aad689cc46fa440d5d371de804c218123064d25eefe414f2cae24c",
  },
} as const;

export const POOL_ABI = [
  "function currentBatchId() view returns (uint256)",
  "function feeBps() view returns (uint64)",
  "function cQuote() view returns (address)",
  "function cBase() view returns (address)",
  "function lpTreasury() view returns (address)",
  "function pendingLpTreasury() view returns (address)",
  "function proposeLpTreasury(address newTreasury)",
  "function acceptLpTreasury()",
  "function grantLpInventoryAuditAccess(address auditor)",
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
