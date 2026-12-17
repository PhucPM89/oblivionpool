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
    cBase_cWBNB: "0xB11F2be35f376075297366059Bc0D2825137a800",
    oblivionPool: "0x020742Df1e41da3473a7Ff99501b06D258C7743f",
  },
  deployTxs: {
    cWBNB: "0xb48aa48f99fa33a0405898b4810052d378aaebfcf961ea22e3da4b77a97f431e",
    oblivionPool: "0xf0b3fe2eeb7582abb5d4213ffa4b586a42220486716d082197dc47829acd2a77",
  },
  verifiedBatch1Proof: {
    traderB: "0xDc7705c32B2c5c3b027faC0e14614726F8EC14Bb",
    wrapCusdcA: "0x2b06f5affb7dd8e277866aa15109fec523502308f4bb1946ade4cbc09d06fffb",
    lpAddQuote: "0x531c175b26908eb9dd8bd57f47f3746781d27a8ec61a0a7ac127771668ed2c29",
    submitBlindOrderA: "0x074748307f7bbfeab078e5de19dfdf03060526b3699f77cf4cccb99a4babc5e2",
    submitBlindOrderB: "0x8897986eb373db95c36d24639676692dd0c9ff0336d9f19fd73dc759a911ad3f",
    requestBatchSettlement: "0xc6d08883d873e25cdbb0aff07b5bc7e8256dc5579c1a44472db056dc3a93194b",
    finalizeBatchSettlement: "0x4dbb3b5baad989a8b2c045f829d253c2e394e2d555a1b5b5a3ea09343085877c",
    claimOrderA: "0x49cd77bcd49b2656a7e16a9db52ce37648e183bb3091954f4bb41b4cf2f37927",
    claimOrderB: "0x1b98920761e8187d56cca48ff9e017da5bc2527bc69b6b5f4a7ac2a8233d11d0",
    openBatch2: "0x6ed0420c13153a6d544b7f6a75cc1a740ad9c9191a453dd7366e183f3f475ef6",
  },
} as const;

export const POOL_ABI = [
  "function currentBatchId() view returns (uint256)",
  "function feeBps() view returns (uint64)",
  "function cQuote() view returns (address)",
  "function cBase() view returns (address)",
  "function lpTreasury() view returns (address)",
  "function pendingLpTreasury() view returns (address)",
  "function lpMinOraclePrice() view returns (uint64)",
  "function lpMaxOraclePrice() view returns (uint64)",
  "function setLpPriceCollar(uint64 minPrice, uint64 maxPrice)",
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
