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
    cBase_cWBNB: "0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840",
    oblivionPool: "0x9831750357CC4cE3f7d7D32B2d5F507CA7Ac56CA",
  },
  deployTxs: {
    cWBNB: "0x4626acd5d35c0e5461b9b247e9c447180b859d9238e4df4ae35afe6470709685",
    oblivionPool: "0x5335c9c3701d7df0f3c6b96700469fc26829be2f34838cfee3eaebf25f30c39c",
    bindChainlinkFeed: "0xf8b56ab3bf6a37c6eca0f76617a182f83513c0da8ba2ff693b74e07ab48d94db",
  },
  verifiedBatch1Proof: {
    traderB: "0x8F0d69213c8E7027a90f1a9dac507feb412Ab6e9",
    wrapCusdcA: "0x63c3af96e4e19b44aa10820359ac09b03c466dc2b1deb348a78716bcb3e7d5d3",
    lpAddQuote: "0x11da530e412569ab4913f71934c0159e6567ae2b0f3567036146a88306f911dc",
    submitBlindOrderA: "0x6800eae89dbaa1845feab29a8f0682042cc2d0724cd274603b4c6c69f2f9008d",
    submitBlindOrderB: "0x33d6d11fee9f9ebffb02c7109571ddd690d0e6d109a3455b505e247e361d081f",
    requestBatchSettlement: "0x1129613aefbe1c44ca94bc54d496a2a94c92927fd1f9254b102e4736bac6f300",
    finalizeBatchSettlement: "0x4be20475d9f7a019bdcc36805bd99ca792a2509265ba6545c33fe2aeacfc3de1",
    claimOrderA: "0x52124b1712ab81bfe157f92a151c5010f49216a4fe4bd2345d23338bd7673b6e",
    claimOrderB: "0x372331df39104124b1c210414a493b7bda1dd6cad442e962b58efd40164b5ce7",
    openBatch2: "0xbd74e89a985c49d8ffd5e6cb479c0335fe8806ae9160f0f2ec41d7cc0feb7c06",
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
  "function BASE_LOT() view returns (uint64)",
  "function KMS_TIMEOUT() view returns (uint64)",
  "function emergencyRefundExpiredBatch(uint256 batchId)",
  "function getBatchTickPrices(uint256 batchId) view returns (uint64[5])",
  "function getBatchMeta(uint256 batchId) view returns (uint64 oraclePrice, uint64 openedAt, uint64 closesAt, uint64 settlementRequestedAt, uint32 orderCount, uint8 state, bytes32 outcomeHandle, uint8 clearingTick, uint64 clearingPrice, uint8 heavyScaleQuart)",
  "function getLpInventoryHandles() view returns (bytes32 invQuote, bytes32 invBase)",
  "function getVaultBalances(address user) view returns (bytes32 quoteBal, bytes32 baseBal)",
  "function getBatchEncryptedAnalytics(uint256 batchId) view returns (bytes32 matchedBase, bytes32 netBaseImbalance, bytes32 totalFeeQuote)",
  "function getOrderMeta(uint256 batchId, uint256 orderIndex) view returns (address trader, bytes32 isBuy, bytes32 lotCount, bytes32 limitPrice, bytes32 lockedQuote, bool claimed)",
  "function submitBlindOrder(bytes32 encIsBuy, bytes32 encBaseAmount, bytes32 encLimitPrice, bytes inputProof) returns (uint256 batchId, uint256 orderIndex)",
  "function requestBatchSettlement(uint256 batchId) returns (bytes32 outcomeHandle)",
  "function finalizeBatchSettlement(uint256 batchId, uint8 packedOutcomeCleartext, bytes decryptionProof)",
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
