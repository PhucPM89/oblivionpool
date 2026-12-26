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
    oblivionClearingLib: "0xA4d1149d3D28e02D2F76a5F41e5EAb3AC9C19FC1",
    oblivionPool: "0x4E7cF108DF5F67F7F1941Ce4fCCBe2923116C286",
  },
  deployTxs: {
    cWBNB: "0x4626acd5d35c0e5461b9b247e9c447180b859d9238e4df4ae35afe6470709685",
    oblivionClearingLib: "0xc59db7dfb611c80e3697510cb8d5dc6dbab4b131949430deeb066fe96e95f047",
    oblivionPool: "0x1f7bcab74850fb2caf68ca8f851ad9241613149f1d335280d50dfab28b12e25a",
    bindChainlinkFeed: "0x903e071cfacba6607caab911356c97501e7f615dad230043028424622164a28f",
  },
  verifiedBatch1Proof: {
    traderB: "0xD3aB7b26A1F6cE31cd0480Ac98F2f9958659D15C",
    wrapCusdcA: "0xd940a21191332c0301614d4eca81cac936a2a86e3b8081763d041f6b01d88f20",
    lpAddQuote: "0x351b7dac8401e191610bfbf6e5f0a5368f776f373817b8761d833db13eb9dd7f",
    setAgentCap: "0x5f8d4717f3040e122bcbc6d73cda2d482ac12f8a704e643c34f6a91e31d881f7",
    submitBlindOrderA: "0x83d6d46cc621b8ba02e5dfad115a573441e3e936ad29eb95ee87723c3c7e2068",
    submitBlindOrderB: "0x0b15e5b8da68ba319525a510d6debecc7d1b5b2ca8d7a9cdd407b6d34972cda0",
    submitAgentOverCapClamped: "0x16dda94be9b42d07218e8896944a86f39ed1c5e9efdbe18e4f1ead7b24069133",
    requestBatchSettlement: "0x01d583e7ad1cf2209bbbabaf842bb8917028b4d0e06885dea73b8edc62743cd2",
    finalizeBatchSettlement: "0xc249633f1cba6469399cecbdf8e9c33d205d3f45cc9670fa6a18bef45ef6ecfe",
    claimOrderA: "0x4db0585eebfd8441c91ff776c0e13f1b4a5d37778494301fb0d8e4d153b417c2",
    claimOrderB: "0xd6c8d2828a873fa76362844224b9123cce0c167f8e2f8e272a4fcc598679a9cd",
    claimOrderAgentClamped: "0x3dfe05eb4eaa1814cb0814ed1bbbc3d7ba529e2ae319a5d959bbe6567a7db948",
    openBatch2: "0x3519464fa091a4c9b758450352f8573f773e3b6037c14a0d6b9f101b333ffc1d",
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
  "function getLpVpinRegimeHandle() view returns (bytes32)",
  "function metaOrderNonces(address) view returns (uint256)",
  "function permitBlindRelayer(address trader, address relayer, uint64 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function getVaultBalances(address user) view returns (bytes32 quoteBal, bytes32 baseBal)",
  "function getBatchEncryptedAnalytics(uint256 batchId) view returns (bytes32 matchedBase, bytes32 netBaseImbalance, bytes32 totalFeeQuote)",
  "function getOrderMeta(uint256 batchId, uint256 orderIndex) view returns (address trader, bytes32 isBuy, bytes32 lotCount, bytes32 limitPrice, bytes32 lockedQuote, bool claimed)",
  "function submitBlindOrder(bytes32 encIsBuy, bytes32 encBaseAmount, bytes32 encLimitPrice, bytes inputProof) returns (uint256 batchId, uint256 orderIndex)",
  "function submitBlindOrderFor(address treasury, bytes32 encIsBuy, bytes32 encBaseAmount, bytes32 encLimitPrice, bytes inputProof) returns (uint256 batchId, uint256 orderIndex)",
  "function setAgentEncryptedCap(address agent, bytes32 encMaxQuotePerBatch, bytes32 encMaxBasePerBatch, uint64 expiresAt, bytes inputProof)",
  "function revokeAgentCap(address agent)",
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
