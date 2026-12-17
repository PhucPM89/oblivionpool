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
    cBase_cWBNB: "0x66D64d677297274FeD7611414e6C0F11d4B2d1D0",
    oblivionPool: "0x440c567966F0a0644f67b1568cEaF07190608A08",
  },
  deployTxs: {
    cWBNB: "0xe4b18dd31eaf1c5463f5161a64047f4d26ee1e46d3d186410c7b0adc18387738",
    oblivionPool: "0x1686ff602f564e8f47ffbf619173138efdeef0cb97dd1abcd9780296d3a7abca",
  },
  verifiedBatch1Proof: {
    traderB: "0x2B8996f28a4BDa1887548C7A009907AA68c4FE7b",
    wrapCusdcA: "0xc67da00a1c566f3b047412f2e5cc9c1e826231d9a80bbd3081ae1c4122a02485",
    lpAddQuote: "0xf4742421a75366844c6a51f633a42a0d49af7c585fd5e43dee2beb54cae7aaa7",
    submitBlindOrderA: "0x2974636cbf351a08d38d5539a0b945c7a0655587b89c91063db0cd1a4655a4a6",
    submitBlindOrderB: "0x65cab04d92cc7ef642ff5bc189521885ad4a5ca8bc3d07dc854e5f962596b56c",
    requestBatchSettlement: "0xfad6d526cb21b350936621e4f8d841828ce26d72460173cbf760c9b588c127a3",
    finalizeBatchSettlement: "0xe55d302e4bdb56edf26136257b2379f096866c27c28d14e59890d15ad510cd91",
    claimOrderA: "0x9fd4aba3c3934483ca4552f3ba422a9b9d4ea1c9bd377227842bee8813bcef73",
    claimOrderB: "0x820363eb3a5fc3aab9c6db31f87740ae858078d535cb8cf75e66cbc8144de3bd",
    openBatch2: "0x81c0efd032d117e781d6f4ea394e8a38d3fc6de513c85d402c298531c637dd3b",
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
  "event BlindOrderSubmitted(uint256 indexed batchId, uint256 indexed orderIndex, address indexed trader)",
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
