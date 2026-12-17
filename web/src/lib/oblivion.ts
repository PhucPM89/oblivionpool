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
    cBase_cWBNB: "0x4fB6E034490c4948fE1BdE3AB574980E5e152556",
    oblivionPool: "0x5c327B32e467271ec215591240a6aB773Fe72D48",
  },
  deployTxs: {
    cWBNB: "0xb698bcea190540d5b38d688d68914cf02b7d265b81b3a2b198d017f49b0d6a4e",
    oblivionPool: "0xd1257df05908fdcf2c4c34b9b386736223afd01155cb41eb8a996f5b23dd672c",
  },
  verifiedBatch1Proof: {
    traderB: "0xD8Ddebe7d8Ae702e02c0B21BF8e28e4Ac4f3B521",
    wrapCusdcA: "0x0ea23d7ae0540b3753d6660b5b89e839a23c63454555518a80fb621dea0a5950",
    lpAddQuote: "0x2a81b939efb53237006f8d801a895a47e6a70d358e53d44c524d75b55c1887d5",
    submitBlindOrderA: "0x13784b8ac546316ac03b047c95dc46ad792324e3f397c0626988bdb659763200",
    submitBlindOrderB: "0xcf150ee6a53ad632e787db93b529320c75781fea6752d0c0f5db1295a5af1361",
    requestBatchSettlement: "0xd346c26e2a565cd688d4118c0c96b1fc952e2d32170810af1b710282087e99a8",
    finalizeBatchSettlement: "0x3429b1aef90c490889dbcb3f70613d0ae05331d65f5b536325934bf5a75687fe",
    claimOrderA: "0x5bca83b86d12b8f89409f47915383975ca50a5c6ee9c5789e38c0832c81a512f",
    claimOrderB: "0x292b05440953dab1a914e2c2f7e2330ef03396abe183f59eba141c6ee14ed7de",
    openBatch2: "0xeb6390f9e7d84b54cf254b75a932661aa9152bb4ad2acd4b3c24732864978678",
  },
} as const;

export const POOL_ABI = [
  "function currentBatchId() view returns (uint256)",
  "function feeBps() view returns (uint64)",
  "function lpMinFeeBps() view returns (uint64)",
  "function cQuote() view returns (address)",
  "function cBase() view returns (address)",
  "function lpTreasury() view returns (address)",
  "function pendingLpTreasury() view returns (address)",
  "function lpMinOraclePrice() view returns (uint64)",
  "function lpMaxOraclePrice() view returns (uint64)",
  "function priceFeed() view returns (address)",
  "function setLpPriceCollar(uint64 minPrice, uint64 maxPrice)",
  "function setLpMinFeeBps(uint64 newMinFeeBps)",
  "function setPriceFeed(address feed, uint64 maxDeviationBps, uint64 maxStaleness)",
  "function traderOrdersInBatch(uint256 batchId, address trader) view returns (uint32)",
  "function MIN_ANALYTICS_K() view returns (uint32)",
  "function proposeLpTreasury(address newTreasury)",
  "function acceptLpTreasury()",
  "function grantLpInventoryAuditAccess(address auditor)",
  "function owner() view returns (address)",
  "function activePendingBatches() view returns (uint256)",
  "function MAX_ORDERS_PER_BATCH() view returns (uint32)",
  "function MAX_ORDERS_PER_TRADER_PER_BATCH() view returns (uint32)",
  "function MIN_ORDER_QUOTE() view returns (uint64)",
  "function KMS_TIMEOUT() view returns (uint64)",
  "function emergencyRefundExpiredBatch(uint256 batchId)",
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
