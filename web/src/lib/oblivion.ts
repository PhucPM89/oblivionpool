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
    oblivionClearingLib: "0x554729dC2d70f29d243bdc2EE070FdE600c2042a",
    oblivionPool: "0x8922CF3AC0032248cD57CE506A2c10AE7e6b9af7",
  },
  deployTxs: {
    cWBNB: "0x4626acd5d35c0e5461b9b247e9c447180b859d9238e4df4ae35afe6470709685",
    oblivionClearingLib: "0xc7cc2d190ba9bdf96ee715dbc98547891cadaf8d5d4f083528608d0d57cf9ec8",
    oblivionPool: "0x377707b53e7978754e1bf91d74f4f9eac3d8cb5abcc34fac205b6abd7531b2da",
    bindChainlinkFeed: "0x4ceaf0fa88ff57eb0f9abfe94076c25fd95bd8918bd824d69e2dd0fa0e75e87c",
  },
  verifiedBatch1Proof: {
    traderB: "0xCc28c85FB362a9de0B70Fb6A2a18149ea82f53D2",
    stealthRecipient0Nonce: "0x49a8D5945584548E17E441a2b9fDefC9ce316100",
    wrapCusdcA: "0x3f8e6c8db31c0ceeca138d0cd476d6629cf815760121be9b22ba02d396f8c9c2",
    lpAddQuote: "0x8c4ad7a22c6481fa2327373acdb2be6a5e75ac3758e386f0249b1f924f20bccb",
    setAgentCap: "0xf56f2141695539889a3d9809ece1242de381c800253d8c25634e84ea89257075",
    submitBlindOrderA: "0x0bc5596b5516ecce9d1d11f23fd20283a2c1975954e1150bbd83bea2039f7be6",
    submitBlindOrderB: "0x1e08e90ddd122908f5ef6f50b1fda65fd11d2fe0c2743bb03d5682d80488ec72",
    submitAgentOverCapClamped: "0x466b78646ed1c84cd8bb0c1a183e76a6d2fc4f093e1a05a59f7a72714d6c6db0",
    requestBatchSettlement: "0x36746f981b37e1f83d76b71f1eabf57addb12907ee8ebccd806fafc08f243789",
    finalizeBatchSettlement: "0x3708f66c0ce9be5f6e0dee77f5e5ebbd07b5a4503b35b3fd533df9ea1f87aa41",
    armStealthClaimA: "0xec82836061a67c721ba2dea473c87ee33117936d27706eb6bd39e39fd3646e07",
    claimOrderA: "0x54cefee998384d0c884d496ad2f8e1279c1fa406ae7a5b205f903b5db6af0e2d",
    claimOrderB: "0x710e521029223a8e608b6a9b6c447337f4a92ed12ba996da20dc88fff049ee62",
    claimOrderAgentClamped: "0x1e8f2f8b4aa0d725178e32d18a3ed9f00a1a524faa1e9adf5a347ac0c9882dcc",
    openBatch2: "0x3ae4897d7b1bba3fbb4a580a138a2a37fa99b93594b253121a9afe56d629c078",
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
