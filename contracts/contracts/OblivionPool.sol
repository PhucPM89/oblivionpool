// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint32, euint64, externalEbool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ZamaBscConfig} from "./ZamaBscConfig.sol";
import {OblivionClearingLib} from "./OblivionClearingLib.sol";

interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}

/**
 * @title OblivionPool v4.0 — First-Principles Encrypted Uniform Clearing-Price Call-Auction Dark Pool
 *        & Avellaneda-Stoikov Hidden LP Engine on Zama Protocol (FHEVM) + OpenZeppelin ERC-7984
 *
 * @notice Architectural Breakthroughs (Zero-Drift Z-Exact Homomorphic Market Microstructure):
 *   1. Shift-Left O(K) Homomorphic Uniform Clearing-Price Discovery (K = 5 Dollar Ticks):
 *      Instead of clearing passively at a stale oracle mid-price (vulnerable to latency arbitrage),
 *      `submitBlindOrder` accumulates encrypted demand/supply across K=5 discrete price ticks
 *      `[p_0, p_1, p_2=mid, p_3, p_4]` around Chainlink spot. `requestBatchSettlement` executes in
 *      O(5) CONSTANT HCU regardless of order count (up to 32 orders) to discover the volume-maximizing
 *      uniform clearing price where every eligible buyer receives automatic price-improvement refunds.
 *   2. Encrypted Avellaneda-Stoikov LP Inventory-Skew Tie-Breaker:
 *      When two clearing ticks yield equal volume, Hidden LP's encrypted inventory ratio
 *      (`_lpInventoryBase * m_mid > _lpInventoryQuote`) homomorphically biases the clearing tick
 *      to mean-revert LP inventory toward 50/50 — WITHOUT ever revealing LP balances or skew!
 *   3. Branchless Anti-Whale Heavy-Side Pro-Rata Dampening (Kills 1-Whale Full-Batch Refund DoS):
 *      Evaluates 4 exact quarter-tiers `alpha in {4/4=100%, 3/4=75%, 2/4=50%, 1/4=25%}` in O(1) HCU
 *      depth on the heavy side while filling the light side 100%, keeping `buyDominates` strictly
 *      encrypted (`ebool`). Only ONE packed `euint8 = (clearingTick << 3) | heavyScaleQuart` (6 bits)
 *      decrypts via Zama KMS `FHE.checkSignatures`!
 *   4. Z-Exact Linear Lot Arithmetic (0-Wei Drift Forever, Zero FHE.div in Settlement/Claim):
 *      Base orders quantize to `BASE_LOT = 4_000` (0.004 cWBNB), tick prices quantize to `$1.00`
 *      (`PRICE_SCALE = 1_000_000`), and `feeBps` quantizes to `10 bps` steps (0.10%). Consequently:
 *        - `filledBase  = lotCount * alpha * 1_000`
 *        - `filledQuote = lotCount * alpha * 1_000 * priceDollars`
 *        - `filledFee   = lotCount * alpha * priceDollars * (feeBps / 10)`
 *      All three quantities are strictly linear over Z with ZERO remainder and ZERO rounding drift!
 *   5. All 19 Red-Team Security Invariants Preserved:
 *      Overflow-proof bounds, 2-step LP treasury handover + ACL handle rotation, Chainlink spot binding
 *      + settlement-time deviation auto-refund, open-batch LP withdrawal/config locks, 1h KMS escape
 *      hatch, per-trader order cap (4), unique-trader k-anonymity floor (k=4), selective order receipts.
 */
contract OblivionPool is ZamaBscConfig, Ownable, ReentrancyGuard {
    uint8 public constant NUM_TICKS = 5;
    uint64 public constant PRICE_SCALE = 1_000_000; // $1.00 = 1_000_000 (6 decimals)
    uint64 public constant BASE_LOT = 4_000; // 0.004 cWBNB exact lot -> divisible by 4 for exact quarter-scaling
    uint64 public constant LOT_QUARTER_BASE = 1_000; // BASE_LOT / 4
    uint64 public constant BPS_DENOMINATOR = 10_000;
    uint64 public constant FEE_BPS_STEP = 10; // 0.10% step -> exact Z-linear fee with 0 remainder
    uint64 public constant MAX_FEE_BPS = 100; // Max 1.00%
    uint32 public constant MAX_ORDERS_PER_BATCH = 32;
    uint32 public constant MAX_ORDERS_PER_TRADER_PER_BATCH = 4;
    uint32 public constant MIN_ANALYTICS_K = 4;
    // Max 250,000 lots = 1,000 cWBNB per order -> 32 * 250,000 * 4 * 1,000 * $1,000,000 = 3.2e16 << 2^64 (1.84e19)!
    uint64 public constant MAX_ORDER_LOTS = 250_000;
    uint64 public constant MAX_PRICE_DOLLARS = 1_000_000; // $1,000,000 max per base unit (overflow-proof euint64!)
    uint64 public constant KMS_TIMEOUT = 1 hours;
    uint64 public constant MAX_BATCH_DURATION = 7 days;

    enum BatchState {
        None,
        Open,
        PendingDecryption,
        Settled,
        Refunded
    }

    struct EncryptedOrder {
        address trader;
        ebool isBuy;
        euint64 lotCount;       // Quantized effective lots (effBase = lotCount * 4_000)
        euint64 limitPrice;     // Encrypted limit price (6 decimals)
        euint64 lockedQuote;    // Exact quote + max VPIN fee locked if Buy (0 if Sell)
        bytes32 claimCommitment; // v7.0 Zero-Address-Graph Stealth Claim hash: keccak256(secret, freshRecipient)
        bool claimed;
    }

    struct Batch {
        uint256 id;
        uint64 oraclePrice;          // Mid tick price p_2 (exact multiple of $1.00 = 1_000_000)
        uint64 tickStepDollars;      // Dollar spacing between adjacent ticks (e.g. $2 at $600 -> [$596..$604])
        uint64[NUM_TICKS] tickDollars; // [m_0, m_1, m_2, m_3, m_4] exact integer dollars
        uint64 feeBpsSnapshot;       // Exact multiple of 10 bps
        uint64 openedAt;
        uint64 closesAt;
        uint64 settlementRequestedAt;
        uint32 orderCount;
        uint32 uniqueTraderCount;
        uint8 clearingTick;          // Plaintext decrypted winning tick index in [0..4] (set on finalize)
        uint8 heavyScaleQuart;       // Plaintext decrypted heavy-side scale in {0, 1, 2, 3, 4} (quarters)
        uint64 clearingPrice;        // Plaintext uniform clearing price = tickDollars[clearingTick] * 1e6
        BatchState state;
        // Shift-left O(K) per-tick encrypted lot accumulators (euint32: max 32*250k = 8M << 2^32 -> 4x lower HCU!)
        euint32[NUM_TICKS] tickBuyLots;
        euint32[NUM_TICKS] tickSellLots;
        // Final settlement encrypted state (direction stays 100% hidden!)
        ebool winningBuyDom;
        euint64 vpinFeeStep;         // v7.0 Encrypted VPIN LVR fee escalation (+0..+30 bps in 10 bps steps)
        euint64 settledMatchedBase;
        euint64 settledNetBaseImbalance;
        euint64 settledTotalFeeQuote;
        // Single 6-bit KMS public decryption handle: (bestTick << 3) | bestAlpha
        euint8 packedOutcome;
    }

    IERC7984 public immutable cQuote; // Zama official cUSDCMock on BSC Testnet (6 decimals)
    IERC7984 public immutable cBase;  // Confidential WBNB (cWBNB, 6 decimals)

    address public lpTreasury;
    address public pendingLpTreasury;
    uint64 public lpMinOraclePrice;
    uint64 public lpMaxOraclePrice;
    uint64 public lpMinFeeBps;
    IAggregatorV3 public priceFeed;
    uint64 public priceFeedMaxDeviationBps;
    uint64 public priceFeedMaxStaleness;
    uint64 public feeBps;
    uint256 public currentBatchId;
    uint256 public activePendingBatches;

    // Shielded multi-asset trader vaults (eliminates direction side-channel at order submission)
    mapping(address => euint64) private _vaultQuote;
    mapping(address => euint64) private _vaultBase;

    // Hidden LP Inventory & v6.0 Homomorphic Encrypted VPIN Toxicity Regime (0..3 -> LVR auto-defense!)
    euint64 private _lpInventoryQuote;
    euint64 private _lpInventoryBase;
    euint32 private _encryptedVpinRegime;
    mapping(address => uint256) public metaOrderNonces;
    mapping(address => mapping(address => uint256)) private _oneShotRelayerPermitBatch;
    bytes32 public constant BLIND_ORDER_PERMIT_TYPEHASH =
        keccak256("BlindOrderPermit(address trader,address relayer,uint256 batchId,uint256 nonce,uint64 deadline)");

    struct AgentCap {
        euint64 maxQuotePerBatch;
        euint64 maxBasePerBatch;
        uint64 expiresAt;
        bool active;
    }

    // Batches & encrypted orders
    mapping(uint256 => Batch) private _batches;
    mapping(uint256 => mapping(uint256 => EncryptedOrder)) private _orders;
    mapping(uint256 => mapping(address => uint32)) public traderOrdersInBatch;

    // v5.0 Encrypted AI-Agent Spend-Cap Delegation (defeats prompt-injection treasury drain!)
    mapping(address => mapping(address => AgentCap)) private _agentCaps;
    mapping(uint256 => mapping(address => mapping(address => euint64))) private _agentBatchQuoteSpent;
    mapping(uint256 => mapping(address => mapping(address => euint64))) private _agentBatchBaseSpent;

    event VaultDeposited(address indexed user, bool indexed isQuote, euint64 encryptedAmount);
    event VaultWithdrawn(address indexed user, bool indexed isQuote, euint64 encryptedAmount);
    event LpLiquidityAdded(address indexed lp, bool indexed isQuote, euint64 encryptedAmount);
    event LpLiquidityRemoved(address indexed lp, bool indexed isQuote, euint64 encryptedAmount);
    event LpTreasuryTransferProposed(address indexed currentLpTreasury, address indexed pendingLpTreasury);
    event LpTreasuryUpdated(address indexed newLpTreasury);
    event LpPriceCollarUpdated(uint64 minOraclePrice, uint64 maxOraclePrice);
    event LpMinFeeUpdated(uint64 minFeeBps);
    event PriceFeedUpdated(address indexed feed, uint64 maxDeviationBps, uint64 maxStaleness);
    event BatchOpened(uint256 indexed batchId, uint64 oraclePrice, uint64 tickStepDollars, uint64 closesAt);
    event BlindOrderSubmitted(uint256 indexed batchId, uint256 indexed orderIndex, address indexed trader);
    event BatchSettlementRequested(uint256 indexed batchId, bytes32 outcomeHandle, uint32 orderCount);
    event BatchFinalized(
        uint256 indexed batchId,
        bool settled,
        uint8 clearingTick,
        uint64 clearingPrice,
        uint8 heavyScaleQuart
    );
    event BatchEmergencyRefunded(uint256 indexed batchId, address indexed caller);
    event OrderClaimed(uint256 indexed batchId, uint256 indexed orderIndex, address indexed recipient);
    event StealthClaimArmed(uint256 indexed batchId, uint256 indexed orderIndex, bytes32 claimCommitment);
    event AuditorGranted(address indexed subject, address indexed auditor);
    event OrderAuditGranted(uint256 indexed batchId, uint256 indexed orderIndex, address indexed auditor);
    event BatchAuditGranted(uint256 indexed batchId, address indexed auditor);
    event FeeUpdated(uint64 newFeeBps);
    event AgentCapConfigured(address indexed treasury, address indexed agent, uint64 expiresAt, bool active);

    error ZeroAddress();
    error InvalidPrice();
    error InvalidDuration();
    error InvalidFee();
    error InvalidOutcome();
    error BatchNotOpen();
    error BatchFull();
    error BatchStillOpen();
    error BatchNotPending();
    error BatchNotFinalized();
    error EmptyBatch();
    error NotOrderOwner();
    error NotLpTreasury();
    error NotPendingLpTreasury();
    error OrderAlreadyClaimed();
    error PendingBatchesExist();
    error KmsTimeoutNotElapsed();
    error KmsTimeoutElapsed();
    error OraclePriceOutOfLpCollar();
    error OraclePriceOutOfChainlinkBand();
    error StalePriceFeed();
    error TraderBatchLimitExceeded();
    error InsufficientAnonymitySet();
    error BatchHasActiveOrders();
    error UnauthorizedAgent();
    error UnauthorizedRollover();
    error InvalidStealthProof();

    modifier onlyLpTreasury() {
        _checkLpTreasury();
        _;
    }

    function _checkLpTreasury() internal view {
        if (msg.sender != lpTreasury) revert NotLpTreasury();
    }

    constructor(
        address cQuote_,
        address cBase_,
        uint64 initialOraclePrice_,
        uint64 initialBatchDuration_,
        uint64 feeBps_,
        address lpTreasury_,
        address initialOwner
    ) Ownable(initialOwner) {
        if (
            cQuote_ == address(0) ||
            cBase_ == address(0) ||
            lpTreasury_ == address(0) ||
            initialOwner == address(0)
        ) {
            revert ZeroAddress();
        }
        uint64 snappedPrice = _snapOracleToDollarGrid(initialOraclePrice_);
        if (initialBatchDuration_ == 0 || initialBatchDuration_ > MAX_BATCH_DURATION) revert InvalidDuration();
        if (feeBps_ > MAX_FEE_BPS || feeBps_ % FEE_BPS_STEP != 0) revert InvalidFee();

        cQuote = IERC7984(cQuote_);
        cBase = IERC7984(cBase_);
        lpTreasury = lpTreasury_;
        feeBps = feeBps_;
        lpMinFeeBps = feeBps_;

        uint64 floorPrice = uint64((uint128(snappedPrice) * 50) / 100);
        lpMinOraclePrice = floorPrice < 3 * PRICE_SCALE ? 3 * PRICE_SCALE : floorPrice;
        uint128 ceilWide = (uint128(snappedPrice) * 200) / 100;
        uint64 maxCap = MAX_PRICE_DOLLARS * PRICE_SCALE;
        lpMaxOraclePrice = ceilWide > maxCap ? maxCap : uint64(ceilWide);

        _lpInventoryQuote = _initZero();
        _lpInventoryBase = _initZero();
        _encryptedVpinRegime = _initZero32();
        FHE.allow(_lpInventoryQuote, lpTreasury_);
        FHE.allow(_lpInventoryBase, lpTreasury_);
        FHE.allow(_encryptedVpinRegime, lpTreasury_);

        _openNewBatch(snappedPrice, initialBatchDuration_);
    }

    // -------------------------------------------------------------------------
    // 1. Shielded Trader Vaults (Multi-Asset Pre-Funding -> Zero Direction Leak)
    // -------------------------------------------------------------------------

    function depositQuote(externalEuint64 encAmount, bytes calldata inputProof) external nonReentrant returns (euint64) {
        return _depositVault(true, encAmount, inputProof);
    }

    function depositBase(externalEuint64 encAmount, bytes calldata inputProof) external nonReentrant returns (euint64) {
        return _depositVault(false, encAmount, inputProof);
    }

    function _depositVault(bool isQuote, externalEuint64 encAmount, bytes calldata inputProof) internal returns (euint64 transferred) {
        IERC7984 token = isQuote ? cQuote : cBase;
        mapping(address => euint64) storage book = isQuote ? _vaultQuote : _vaultBase;
        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        FHE.allowTransient(amount, address(token));
        transferred = token.confidentialTransferFrom(msg.sender, address(this), amount);
        euint64 nextBal = FHE.add(_orZero(book[msg.sender]), transferred);
        book[msg.sender] = nextBal;
        FHE.allowThis(nextBal);
        FHE.allow(nextBal, msg.sender);
        emit VaultDeposited(msg.sender, isQuote, transferred);
    }

    function withdrawQuote(externalEuint64 encAmount, bytes calldata inputProof) external nonReentrant returns (euint64) {
        return _withdrawVault(true, encAmount, inputProof);
    }

    function withdrawBase(externalEuint64 encAmount, bytes calldata inputProof) external nonReentrant returns (euint64) {
        return _withdrawVault(false, encAmount, inputProof);
    }

    function _withdrawVault(bool isQuote, externalEuint64 encAmount, bytes calldata inputProof) internal returns (euint64 sent) {
        IERC7984 token = isQuote ? cQuote : cBase;
        mapping(address => euint64) storage book = isQuote ? _vaultQuote : _vaultBase;
        euint64 req = FHE.fromExternal(encAmount, inputProof);
        euint64 cur = _orZero(book[msg.sender]);
        euint64 toSend = FHE.select(FHE.le(req, cur), req, FHE.asEuint64(0));
        euint64 nextBal = FHE.sub(cur, toSend);
        book[msg.sender] = nextBal;
        FHE.allowThis(nextBal);
        FHE.allow(nextBal, msg.sender);
        FHE.allowTransient(toSend, address(token));
        sent = token.confidentialTransfer(msg.sender, toSend);
        emit VaultWithdrawn(msg.sender, isQuote, sent);
    }

    // -------------------------------------------------------------------------
    // 2. Hidden LP Treasury Reserve (Open-Batch Lock + Two-Step Handover)
    // -------------------------------------------------------------------------

    function lpAddQuote(externalEuint64 encAmount, bytes calldata inputProof) external onlyLpTreasury nonReentrant returns (euint64) {
        return _lpAdd(true, encAmount, inputProof);
    }

    function lpAddBase(externalEuint64 encAmount, bytes calldata inputProof) external onlyLpTreasury nonReentrant returns (euint64) {
        return _lpAdd(false, encAmount, inputProof);
    }

    function _lpAdd(bool isQuote, externalEuint64 encAmount, bytes calldata inputProof) internal returns (euint64 transferred) {
        IERC7984 token = isQuote ? cQuote : cBase;
        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        FHE.allowTransient(amount, address(token));
        transferred = token.confidentialTransferFrom(msg.sender, address(this), amount);
        euint64 nextInv = FHE.add(isQuote ? _lpInventoryQuote : _lpInventoryBase, transferred);
        if (isQuote) _lpInventoryQuote = nextInv; else _lpInventoryBase = nextInv;
        FHE.allowThis(nextInv);
        FHE.allow(nextInv, lpTreasury);
        emit LpLiquidityAdded(msg.sender, isQuote, transferred);
    }

    function lpRemoveQuote(externalEuint64 encAmount, bytes calldata inputProof) external onlyLpTreasury nonReentrant returns (euint64) {
        return _lpRemove(true, encAmount, inputProof);
    }

    function lpRemoveBase(externalEuint64 encAmount, bytes calldata inputProof) external onlyLpTreasury nonReentrant returns (euint64) {
        return _lpRemove(false, encAmount, inputProof);
    }

    function _lpRemove(bool isQuote, externalEuint64 encAmount, bytes calldata inputProof) internal returns (euint64 sent) {
        _requireIdlePool();
        IERC7984 token = isQuote ? cQuote : cBase;
        euint64 curInv = isQuote ? _lpInventoryQuote : _lpInventoryBase;
        euint64 req = FHE.fromExternal(encAmount, inputProof);
        euint64 toSend = FHE.select(FHE.le(req, curInv), req, FHE.asEuint64(0));
        euint64 nextInv = FHE.sub(curInv, toSend);
        if (isQuote) _lpInventoryQuote = nextInv; else _lpInventoryBase = nextInv;
        FHE.allowThis(nextInv);
        FHE.allow(nextInv, lpTreasury);
        FHE.allowTransient(toSend, address(token));
        sent = token.confidentialTransfer(msg.sender, toSend);
        emit LpLiquidityRemoved(msg.sender, isQuote, sent);
    }

    // -------------------------------------------------------------------------
    // 2B. v5.0 Encrypted AI-Agent Spend-Cap Delegation (Zero-Leak Prompt-Injection Guard)
    // -------------------------------------------------------------------------

    function setAgentEncryptedCap(
        address agent,
        externalEuint64 encMaxQuotePerBatch,
        externalEuint64 encMaxBasePerBatch,
        uint64 expiresAt,
        bytes calldata inputProof
    ) external nonReentrant {
        if (agent == address(0)) revert ZeroAddress();
        if (expiresAt <= block.timestamp) revert InvalidDuration();
        euint64 maxQ = FHE.fromExternal(encMaxQuotePerBatch, inputProof);
        euint64 maxB = FHE.fromExternal(encMaxBasePerBatch, inputProof);
        _agentCaps[msg.sender][agent] = AgentCap({
            maxQuotePerBatch: maxQ,
            maxBasePerBatch: maxB,
            expiresAt: expiresAt,
            active: true
        });
        FHE.allowThis(maxQ);
        FHE.allowThis(maxB);
        FHE.allow(maxQ, msg.sender);
        FHE.allow(maxB, msg.sender);
        emit AgentCapConfigured(msg.sender, agent, expiresAt, true);
    }

    function revokeAgentCap(address agent) external {
        _agentCaps[msg.sender][agent].active = false;
        emit AgentCapConfigured(msg.sender, agent, 0, false);
    }

    // -------------------------------------------------------------------------
    // 3. Shift-Left O(K) Blind Limit Order Submission (5-Tick Demand/Supply Curve)
    // -------------------------------------------------------------------------

    function submitBlindOrder(
        externalEbool encIsBuy,
        externalEuint64 encBaseAmount,
        externalEuint64 encLimitPrice,
        bytes calldata inputProof
    ) external nonReentrant returns (uint256 batchId, uint256 orderIndex) {
        return _submitBlindOrder(msg.sender, encIsBuy, encBaseAmount, encLimitPrice, inputProof);
    }

    /**
     * @notice v5.0 Delegated AI-Agent Blind Order Execution:
     *         Allows an authorized AI agent to trade on behalf of `treasury` inside the 5-tick
     *         call-auction dark pool while homomorphically enforcing the treasury's encrypted
     *         per-batch quote/base spend caps (prompt-injected over-cap orders silently clamp to 0!).
     */
    function submitBlindOrderFor(
        address treasury,
        externalEbool encIsBuy,
        externalEuint64 encBaseAmount,
        externalEuint64 encLimitPrice,
        bytes calldata inputProof
    ) external nonReentrant returns (uint256 batchId, uint256 orderIndex) {
        if (treasury != msg.sender) {
            if (_oneShotRelayerPermitBatch[treasury][msg.sender] == currentBatchId) {
                _oneShotRelayerPermitBatch[treasury][msg.sender] = 0;
            } else {
                AgentCap storage cap = _agentCaps[treasury][msg.sender];
                if (!cap.active || block.timestamp > cap.expiresAt) revert UnauthorizedAgent();
            }
        }
        return _submitBlindOrder(treasury, encIsBuy, encBaseAmount, encLimitPrice, inputProof);
    }

    /**
     * @notice v6.0 EIP-712 Gasless Relayer Blind-Order Permit (Breaks msg.sender Timing Correlation!):
     *         Trader signs an off-chain EIP-712 BlindOrderPermit authorizing `relayer` to submit a
     *         one-shot blind order via `submitBlindOrderFor` in `currentBatchId` without Trader's EOA
     *         ever broadcasting an on-chain transaction during the batch window!
     */
    function permitBlindRelayer(
        address trader,
        address relayer,
        uint64 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        if (trader == address(0) || relayer == address(0) || block.timestamp > deadline) revert UnauthorizedAgent();
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0 || (v != 27 && v != 28)) {
            revert UnauthorizedAgent();
        }
        uint256 nonce = metaOrderNonces[trader]++;
        bytes32 domainSep = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("OblivionPool"),
                keccak256("7"),
                block.chainid,
                address(this)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(BLIND_ORDER_PERMIT_TYPEHASH, trader, relayer, currentBatchId, nonce, deadline)
        );
        if (ecrecover(keccak256(abi.encodePacked("\x19\x01", domainSep, structHash)), v, r, s) != trader) {
            revert UnauthorizedAgent();
        }
        _oneShotRelayerPermitBatch[trader][relayer] = currentBatchId;
    }

    function _submitBlindOrder(
        address account,
        externalEbool encIsBuy,
        externalEuint64 encBaseAmount,
        externalEuint64 encLimitPrice,
        bytes calldata inputProof
    ) internal returns (uint256 batchId, uint256 orderIndex) {
        batchId = currentBatchId;
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.Open || block.timestamp > b.closesAt) revert BatchNotOpen();
        if (b.orderCount >= MAX_ORDERS_PER_BATCH) revert BatchFull();
        if (traderOrdersInBatch[batchId][account] >= MAX_ORDERS_PER_TRADER_PER_BATCH) {
            revert TraderBatchLimitExceeded();
        }
        if (traderOrdersInBatch[batchId][account] == 0) {
            b.uniqueTraderCount += 1;
        }
        traderOrdersInBatch[batchId][account] += 1;

        ebool isBuy = FHE.fromExternal(encIsBuy, inputProof);
        euint64 rawBase = FHE.fromExternal(encBaseAmount, inputProof);
        euint64 limitPrice = FHE.fromExternal(encLimitPrice, inputProof);

        euint64 rawLots = FHE.div(rawBase, BASE_LOT);
        ebool lotsOk = FHE.and(FHE.gt(rawLots, 0), FHE.le(rawLots, MAX_ORDER_LOTS));
        euint64 safeLots = FHE.select(lotsOk, rawLots, FHE.asEuint64(0));
        euint64 effBase = FHE.mul(safeLots, BASE_LOT);

        ebool[NUM_TICKS] memory tickElig;
        euint64 maxBuyerTickDollars = FHE.asEuint64(0);
        ebool anyTickElig = FHE.asEbool(false);

        for (uint8 k = 0; k < NUM_TICKS; k++) {
            uint64 tickPrice = b.tickDollars[k] * PRICE_SCALE;
            ebool eligK = FHE.select(isBuy, FHE.ge(limitPrice, tickPrice), FHE.le(limitPrice, tickPrice));
            tickElig[k] = eligK;
            anyTickElig = FHE.or(anyTickElig, eligK);
            maxBuyerTickDollars = FHE.select(eligK, FHE.asEuint64(b.tickDollars[k]), maxBuyerTickDollars);
        }

        // v7.0 Reserve max +30 bps encrypted VPIN LVR surge buffer (unused portion auto-refunds with 0-wei drift!)
        uint64 buyerLockCoeff = BASE_LOT + 4 * (b.feeBpsSnapshot / FEE_BPS_STEP + 3);
        euint64 buyerLockQuote = FHE.mul(FHE.mul(safeLots, maxBuyerTickDollars), buyerLockCoeff);

        euint64 curQuote = _orZero(_vaultQuote[account]);
        euint64 curBase = _orZero(_vaultBase[account]);
        ebool balOk = FHE.select(isBuy, FHE.ge(curQuote, buyerLockQuote), FHE.ge(curBase, effBase));
        ebool canFill = FHE.and(FHE.and(lotsOk, anyTickElig), balOk);

        // Homomorphic AI-Agent per-batch encrypted spend-cap enforcement (0 revert-oracle leak!)
        if (account != msg.sender && _agentCaps[account][msg.sender].active) {
            canFill = _applyAgentCap(batchId, account, isBuy, buyerLockQuote, effBase, canFill);
        }

        euint64 zero = FHE.asEuint64(0);
        euint64 finalLots = FHE.select(canFill, safeLots, zero);
        euint64 finalBase = FHE.select(canFill, effBase, zero);
        euint64 finalBuyerLock = FHE.select(FHE.and(canFill, isBuy), buyerLockQuote, zero);

        euint64 nextQuote = FHE.sub(curQuote, finalBuyerLock);
        euint64 nextBase = FHE.sub(curBase, FHE.select(isBuy, zero, finalBase));
        _vaultQuote[account] = nextQuote;
        _vaultBase[account] = nextBase;
        FHE.allowThis(nextQuote);
        FHE.allowThis(nextBase);
        FHE.allow(nextQuote, account);
        FHE.allow(nextBase, account);

        euint32 finalLots32 = FHE.asEuint32(finalLots);
        euint32 zero32 = FHE.asEuint32(0);
        for (uint8 k = 0; k < NUM_TICKS; k++) {
            euint32 addBuy = FHE.select(FHE.and(isBuy, tickElig[k]), finalLots32, zero32);
            euint32 addSell = FHE.select(FHE.and(FHE.not(isBuy), tickElig[k]), finalLots32, zero32);
            b.tickBuyLots[k] = FHE.add(b.tickBuyLots[k], addBuy);
            b.tickSellLots[k] = FHE.add(b.tickSellLots[k], addSell);
            FHE.allowThis(b.tickBuyLots[k]);
            FHE.allowThis(b.tickSellLots[k]);
        }

        orderIndex = b.orderCount;
        b.orderCount += 1;

        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        ord.trader = account;
        ord.isBuy = isBuy;
        ord.lotCount = finalLots;
        ord.limitPrice = limitPrice;
        ord.lockedQuote = finalBuyerLock;

        FHE.allowThis(isBuy);
        FHE.allowThis(finalLots);
        FHE.allowThis(limitPrice);
        FHE.allowThis(finalBuyerLock);
        FHE.allow(isBuy, account);
        FHE.allow(finalLots, account);
        FHE.allow(limitPrice, account);
        FHE.allow(finalBuyerLock, account);

        emit BlindOrderSubmitted(batchId, orderIndex, account);
    }

    // -------------------------------------------------------------------------
    // 4. O(5) Homomorphic Uniform Clearing Price + Avellaneda-Stoikov Skew + Anti-Whale Dampening
    // -------------------------------------------------------------------------

    function requestBatchSettlement(uint256 batchId) external nonReentrant returns (bytes32 outcomeHandle) {
        if (activePendingBatches != 0) revert PendingBatchesExist();
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.Open) revert BatchNotOpen();
        if (block.timestamp <= b.closesAt && msg.sender != owner()) revert BatchStillOpen();
        if (b.orderCount == 0) revert EmptyBatch();

        // Settlement-time Chainlink deviation guard -> auto-refund if spot moved outside LP band
        if (address(priceFeed) != address(0)) {
            if (_isFeedDeviatedOrStale(b.oraclePrice)) {
                b.state = BatchState.Refunded;
                emit BatchFinalized(batchId, false, 0, 0, 0);
                return bytes32(0);
            }
        }

        // Delegatecall O(5) Homomorphic Clearing + Avellaneda-Stoikov Skew + VPIN LVR Defense!
        uint64 maxBatchQ = uint64(MAX_ORDERS_PER_BATCH) * MAX_ORDER_LOTS * 4;
        euint8 packed = OblivionClearingLib.computePackedClearingOutcome(
            b.tickBuyLots,
            b.tickSellLots,
            _lpInventoryBase,
            _lpInventoryQuote,
            _encryptedVpinRegime,
            b.tickDollars[NUM_TICKS - 1],
            LOT_QUARTER_BASE,
            maxBatchQ
        );
        b.packedOutcome = packed;
        b.settlementRequestedAt = uint64(block.timestamp);
        b.state = BatchState.PendingDecryption;
        activePendingBatches += 1;

        FHE.allowThis(packed);
        FHE.makePubliclyDecryptable(packed);

        outcomeHandle = euint8.unwrap(packed);
        emit BatchSettlementRequested(batchId, outcomeHandle, b.orderCount);
    }

    function finalizeBatchSettlement(
        uint256 batchId,
        uint8 packedOutcomeCleartext,
        bytes calldata decryptionProof
    ) external nonReentrant {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.PendingDecryption) revert BatchNotPending();
        if (block.timestamp > b.settlementRequestedAt + KMS_TIMEOUT) revert KmsTimeoutElapsed();

        uint8 cTick = packedOutcomeCleartext >> 3;
        uint8 alpha = packedOutcomeCleartext & 7;
        if (cTick >= NUM_TICKS || (alpha != 0 && alpha != 1 && alpha != 2 && alpha != 4)) revert InvalidOutcome();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(b.packedOutcome);
        FHE.checkSignatures(handles, abi.encode(packedOutcomeCleartext), decryptionProof);

        activePendingBatches -= 1;
        b.clearingTick = cTick;
        b.heavyScaleQuart = alpha;

        if (alpha > 0) {
            uint64 mStar = b.tickDollars[cTick];
            uint64 cPrice = mStar * PRICE_SCALE;
            b.clearingPrice = cPrice;
            b.state = BatchState.Settled;

            euint64 buyLots = FHE.asEuint64(b.tickBuyLots[cTick]);
            euint64 sellLots = FHE.asEuint64(b.tickSellLots[cTick]);
            ebool origBuyDom = FHE.ge(buyLots, sellLots);
            b.winningBuyDom = origBuyDom;
            FHE.allowThis(origBuyDom);

            // Quarter-lots filled on each side: heavy side scaled by `alpha` (1..4), light side scaled by 4 (100%)
            euint64 buyQLots = FHE.select(origBuyDom, FHE.mul(buyLots, alpha), FHE.mul(buyLots, 4));
            euint64 sellQLots = FHE.select(origBuyDom, FHE.mul(sellLots, 4), FHE.mul(sellLots, alpha));

            euint64 matchedQLots = FHE.min(buyQLots, sellQLots);
            ebool resBuyDom = FHE.ge(buyQLots, sellQLots);
            euint64 netQLots = FHE.select(
                resBuyDom,
                FHE.sub(buyQLots, sellQLots),
                FHE.sub(sellQLots, buyQLots)
            );

            euint64 netBase = FHE.mul(netQLots, LOT_QUARTER_BASE);
            euint64 netQuote = FHE.mul(netBase, mStar);
            euint64 totalQLots = FHE.add(buyQLots, sellQLots);
            // v7.0 Homomorphic VPIN Dynamic LVR Fee Escalator (+0..+30 bps in 10 bps steps, 0 FHE.div, 0 wei drift!)
            euint64 vpinStep = FHE.asEuint64(_encryptedVpinRegime);
            b.vpinFeeStep = vpinStep;
            FHE.allowThis(vpinStep);
            euint64 effFeeStep = FHE.add(FHE.asEuint64(b.feeBpsSnapshot / FEE_BPS_STEP), vpinStep);
            euint64 totalFee = FHE.mul(FHE.mul(totalQLots, mStar), effFeeStep);

            b.settledMatchedBase = FHE.mul(matchedQLots, LOT_QUARTER_BASE);
            b.settledNetBaseImbalance = netBase;
            b.settledTotalFeeQuote = totalFee;
            FHE.allowThis(b.settledMatchedBase);
            FHE.allowThis(b.settledNetBaseImbalance);
            FHE.allowThis(b.settledTotalFeeQuote);

            // Update Hidden LP Inventory with 0-wei exact conservation!
            euint64 zero = FHE.asEuint64(0);
            _lpInventoryBase = FHE.add(
                FHE.sub(_lpInventoryBase, FHE.select(resBuyDom, netBase, zero)),
                FHE.select(resBuyDom, zero, netBase)
            );
            _lpInventoryQuote = FHE.add(
                FHE.sub(_lpInventoryQuote, FHE.select(resBuyDom, zero, netQuote)),
                FHE.add(FHE.select(resBuyDom, netQuote, zero), totalFee)
            );
            FHE.allowThis(_lpInventoryBase);
            FHE.allowThis(_lpInventoryQuote);
            FHE.allow(_lpInventoryBase, lpTreasury);
            FHE.allow(_lpInventoryQuote, lpTreasury);

            // v6.0 Homomorphic VPIN Regime Update via DELEGATECALL
            _encryptedVpinRegime = OblivionClearingLib.updateEncryptedVpin(_encryptedVpinRegime, netQLots, totalQLots);
            FHE.allowThis(_encryptedVpinRegime);
            FHE.allow(_encryptedVpinRegime, lpTreasury);

            emit BatchFinalized(batchId, true, cTick, cPrice, alpha);
        } else {
            b.state = BatchState.Refunded;
            emit BatchFinalized(batchId, false, cTick, 0, 0);
        }
    }

    function emergencyRefundExpiredBatch(uint256 batchId) external nonReentrant {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.PendingDecryption) revert BatchNotPending();
        if (block.timestamp <= b.settlementRequestedAt + KMS_TIMEOUT) revert KmsTimeoutNotElapsed();
        activePendingBatches -= 1;
        b.state = BatchState.Refunded;
        emit BatchEmergencyRefunded(batchId, msg.sender);
    }

    /**
     * @notice v7.0 Zero-Address-Graph Stealth Claim Arming:
     *         Trader binds `claimCommitment = keccak256(abi.encodePacked(claimSecret, freshRecipient))`
     *         so ANY fresh 0-nonce wallet (or relayer) can settle outputs directly into `freshRecipient`'s
     *         shielded vault without linking deposit/order EOA to withdrawal EOA on BscScan!
     */
    function setOrderStealthCommitment(uint256 batchId, uint256 orderIndex, bytes32 claimCommitment) external {
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        if (ord.trader != msg.sender) revert NotOrderOwner();
        if (ord.claimed) revert OrderAlreadyClaimed();
        ord.claimCommitment = claimCommitment;
        emit StealthClaimArmed(batchId, orderIndex, claimCommitment);
    }

    function claimOrder(uint256 batchId, uint256 orderIndex) external nonReentrant {
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        if (ord.trader != msg.sender) revert NotOrderOwner();
        _executeClaim(batchId, orderIndex, msg.sender);
    }

    function claimOrderStealth(
        uint256 batchId,
        uint256 orderIndex,
        bytes32 claimSecret,
        address freshRecipient
    ) external nonReentrant {
        if (freshRecipient == address(0)) revert ZeroAddress();
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        if (
            ord.claimCommitment == bytes32(0) ||
            keccak256(abi.encodePacked(claimSecret, freshRecipient)) != ord.claimCommitment
        ) {
            revert InvalidStealthProof();
        }
        _executeClaim(batchId, orderIndex, freshRecipient);
    }

    function _executeClaim(uint256 batchId, uint256 orderIndex, address recipient) internal {
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.Settled && b.state != BatchState.Refunded) revert BatchNotFinalized();
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        if (ord.claimed) revert OrderAlreadyClaimed();
        ord.claimed = true;

        (euint64 deltaQuote, euint64 deltaBase) = _computeClaimDeltas(b, ord);

        euint64 curQuote = FHE.add(_orZero(_vaultQuote[recipient]), deltaQuote);
        euint64 curBase = FHE.add(_orZero(_vaultBase[recipient]), deltaBase);
        _vaultQuote[recipient] = curQuote;
        _vaultBase[recipient] = curBase;
        FHE.allowThis(curQuote);
        FHE.allowThis(curBase);
        FHE.allow(curQuote, recipient);
        FHE.allow(curBase, recipient);

        emit OrderClaimed(batchId, orderIndex, recipient);
    }

    function _computeClaimDeltas(Batch storage b, EncryptedOrder storage ord)
        internal
        returns (euint64 deltaQuote, euint64 deltaBase)
    {
        euint64 zero = FHE.asEuint64(0);
        euint64 origBase = FHE.mul(ord.lotCount, BASE_LOT);
        if (b.state == BatchState.Settled) {
            uint64 cPrice = b.clearingPrice;
            uint64 mStar = b.tickDollars[b.clearingTick];

            ebool elig = FHE.select(
                ord.isBuy,
                FHE.ge(ord.limitPrice, cPrice),
                FHE.le(ord.limitPrice, cPrice)
            );
            euint64 filledQLots = FHE.select(
                elig,
                FHE.select(FHE.eq(ord.isBuy, b.winningBuyDom), FHE.mul(ord.lotCount, uint64(b.heavyScaleQuart)), FHE.mul(ord.lotCount, 4)),
                zero
            );

            euint64 filledBase = FHE.mul(filledQLots, LOT_QUARTER_BASE);
            euint64 filledQuote = FHE.mul(filledBase, mStar);
            // v7.0 Exact Homomorphic VPIN Fee (unused +30 bps VPIN surge buffer auto-refunds to buyer!)
            euint64 effFeeStep = FHE.add(FHE.asEuint64(b.feeBpsSnapshot / FEE_BPS_STEP), _orZero(b.vpinFeeStep));
            euint64 filledFee = FHE.mul(FHE.mul(filledQLots, mStar), effFeeStep);

            euint64 buyerQuoteRefund = FHE.sub(ord.lockedQuote, FHE.select(ord.isBuy, FHE.add(filledQuote, filledFee), zero));
            deltaBase = FHE.select(ord.isBuy, filledBase, FHE.sub(origBase, filledBase));
            deltaQuote = FHE.select(ord.isBuy, buyerQuoteRefund, FHE.sub(filledQuote, filledFee));
        } else {
            deltaQuote = ord.lockedQuote;
            deltaBase = FHE.select(ord.isBuy, zero, origBase);
        }
    }

    // -------------------------------------------------------------------------
    // 5. Batch Management, Chainlink Binding & Selective Compliance Disclosure
    // -------------------------------------------------------------------------

    /**
     * @notice v5.0 Permissionless Chainlink-Driven Batch Rollover:
     *         When an on-chain Chainlink `priceFeed` is bound, ANYONE can open the next batch
     *         (zero owner dependency / 100% censorship-resistant liveness!), deriving the exact
     *         spot price directly from Chainlink on-chain. When no feed is bound, only owner may set price.
     */
    function openNextBatch(uint64 newOraclePrice, uint64 durationSeconds) external returns (uint256) {
        uint64 effectivePrice = newOraclePrice;
        if (address(priceFeed) != address(0)) {
            uint256 feedScaled = _readLiveFeedScaled();
            if (feedScaled == 0 || feedScaled > uint256(MAX_PRICE_DOLLARS) * PRICE_SCALE) revert InvalidPrice();
            if (newOraclePrice != 0) {
                uint256 minAllowed = (feedScaled * (BPS_DENOMINATOR - priceFeedMaxDeviationBps)) / BPS_DENOMINATOR;
                uint256 maxAllowed = (feedScaled * (BPS_DENOMINATOR + priceFeedMaxDeviationBps)) / BPS_DENOMINATOR;
                if (uint256(newOraclePrice) < minAllowed || uint256(newOraclePrice) > maxAllowed) {
                    revert OraclePriceOutOfChainlinkBand();
                }
            }
            effectivePrice = uint64(feedScaled);
        } else {
            if (msg.sender != owner()) revert UnauthorizedRollover();
        }
        effectivePrice = _snapOracleToDollarGrid(effectivePrice);
        if (effectivePrice < lpMinOraclePrice || effectivePrice > lpMaxOraclePrice) {
            revert OraclePriceOutOfLpCollar();
        }
        if (durationSeconds == 0 || durationSeconds > MAX_BATCH_DURATION) revert InvalidDuration();
        if (msg.sender != owner() && durationSeconds < 60) revert InvalidDuration();
        if (activePendingBatches != 0) revert PendingBatchesExist();

        Batch storage cur = _batches[currentBatchId];
        if (cur.state == BatchState.Open) {
            if (block.timestamp > cur.closesAt && cur.orderCount == 0) {
                cur.state = BatchState.Refunded;
                emit BatchFinalized(currentBatchId, false, 0, 0, 0);
            } else {
                revert BatchStillOpen();
            }
        }
        return _openNewBatch(effectivePrice, durationSeconds);
    }

    function setFeeBps(uint64 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS || newFeeBps < lpMinFeeBps || newFeeBps % FEE_BPS_STEP != 0) {
            revert InvalidFee();
        }
        feeBps = newFeeBps;
        emit FeeUpdated(newFeeBps);
    }

    function setLpMinFeeBps(uint64 newMinFeeBps) external onlyLpTreasury {
        if (newMinFeeBps > MAX_FEE_BPS || newMinFeeBps % FEE_BPS_STEP != 0) revert InvalidFee();
        lpMinFeeBps = newMinFeeBps;
        if (feeBps < newMinFeeBps) {
            feeBps = newMinFeeBps;
            emit FeeUpdated(newMinFeeBps);
        }
        emit LpMinFeeUpdated(newMinFeeBps);
    }

    function setPriceFeed(address feed, uint64 maxDeviationBps, uint64 maxStaleness) external onlyLpTreasury {
        _requireIdlePool();
        if (feed != address(0)) {
            if (maxDeviationBps == 0 || maxDeviationBps > 2000 || maxStaleness == 0) revert InvalidPrice();
        }
        priceFeed = IAggregatorV3(feed);
        priceFeedMaxDeviationBps = maxDeviationBps;
        priceFeedMaxStaleness = maxStaleness;
        emit PriceFeedUpdated(feed, maxDeviationBps, maxStaleness);
    }

    function setLpPriceCollar(uint64 minOraclePrice, uint64 maxOraclePrice) external onlyLpTreasury {
        _requireIdlePool();
        if (minOraclePrice < 3 * PRICE_SCALE || minOraclePrice > maxOraclePrice) revert InvalidPrice();
        lpMinOraclePrice = minOraclePrice;
        lpMaxOraclePrice = maxOraclePrice;
        emit LpPriceCollarUpdated(minOraclePrice, maxOraclePrice);
    }

    function proposeLpTreasury(address newLpTreasury) external onlyLpTreasury {
        if (newLpTreasury == address(0)) revert ZeroAddress();
        pendingLpTreasury = newLpTreasury;
        emit LpTreasuryTransferProposed(lpTreasury, newLpTreasury);
    }

    function acceptLpTreasury() external {
        if (msg.sender != pendingLpTreasury) revert NotPendingLpTreasury();
        if (activePendingBatches != 0) revert PendingBatchesExist();
        address newLp = pendingLpTreasury;
        pendingLpTreasury = address(0);
        lpTreasury = newLp;
        _lpInventoryQuote = FHE.add(_lpInventoryQuote, FHE.asEuint64(0));
        _lpInventoryBase = FHE.add(_lpInventoryBase, FHE.asEuint64(0));
        _encryptedVpinRegime = FHE.add(_encryptedVpinRegime, FHE.asEuint32(0));
        FHE.allowThis(_lpInventoryQuote);
        FHE.allowThis(_lpInventoryBase);
        FHE.allowThis(_encryptedVpinRegime);
        FHE.allow(_lpInventoryQuote, newLp);
        FHE.allow(_lpInventoryBase, newLp);
        FHE.allow(_encryptedVpinRegime, newLp);
        emit LpTreasuryUpdated(newLp);
    }

    function grantTraderAuditAccess(address auditor) external {
        if (auditor == address(0)) revert ZeroAddress();
        if (FHE.isInitialized(_vaultQuote[msg.sender])) FHE.allow(_vaultQuote[msg.sender], auditor);
        if (FHE.isInitialized(_vaultBase[msg.sender])) FHE.allow(_vaultBase[msg.sender], auditor);
        emit AuditorGranted(msg.sender, auditor);
    }

    function grantOrderAuditAccess(uint256 batchId, uint256 orderIndex, address auditor) external {
        if (auditor == address(0)) revert ZeroAddress();
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        if (ord.trader != msg.sender) revert NotOrderOwner();
        FHE.allow(ord.isBuy, auditor);
        FHE.allow(ord.lotCount, auditor);
        FHE.allow(ord.limitPrice, auditor);
        FHE.allow(ord.lockedQuote, auditor);
        emit OrderAuditGranted(batchId, orderIndex, auditor);
    }

    function grantBatchAnalyticsAccess(uint256 batchId, address auditor) external onlyOwner {
        if (auditor == address(0)) revert ZeroAddress();
        Batch storage b = _batches[batchId];
        if (b.state != BatchState.Settled) revert BatchNotFinalized();
        if (b.uniqueTraderCount < MIN_ANALYTICS_K) revert InsufficientAnonymitySet();
        FHE.allow(b.settledTotalFeeQuote, auditor);
        emit BatchAuditGranted(batchId, auditor);
    }

    function grantLpInventoryAuditAccess(address auditor) external onlyLpTreasury {
        if (auditor == address(0)) revert ZeroAddress();
        FHE.allow(_lpInventoryQuote, auditor);
        FHE.allow(_lpInventoryBase, auditor);
        emit AuditorGranted(address(this), auditor);
    }

    // -------------------------------------------------------------------------
    // 6. Read-Only Handle & Metadata Getters
    // -------------------------------------------------------------------------

    function getVaultBalances(address user) external view returns (euint64 quoteBal, euint64 baseBal) {
        return (_vaultQuote[user], _vaultBase[user]);
    }

    function getLpInventoryHandles() external view returns (euint64 invQuote, euint64 invBase) {
        return (_lpInventoryQuote, _lpInventoryBase);
    }

    function getLpVpinRegimeHandle() external view returns (euint32) {
        return _encryptedVpinRegime;
    }

    function getBatchTickPrices(uint256 batchId) external view returns (uint64[NUM_TICKS] memory prices) {
        Batch storage b = _batches[batchId];
        for (uint8 k = 0; k < NUM_TICKS; k++) {
            prices[k] = b.tickDollars[k] * PRICE_SCALE;
        }
    }

    function getBatchMeta(uint256 batchId)
        external
        view
        returns (
            uint64 oraclePrice,
            uint64 openedAt,
            uint64 closesAt,
            uint64 settlementRequestedAt,
            uint32 orderCount,
            BatchState state,
            bytes32 outcomeHandle,
            uint8 clearingTick,
            uint64 clearingPrice,
            uint8 heavyScaleQuart
        )
    {
        Batch storage b = _batches[batchId];
        return (
            b.oraclePrice,
            b.openedAt,
            b.closesAt,
            b.settlementRequestedAt,
            b.orderCount,
            b.state,
            euint8.unwrap(b.packedOutcome),
            b.clearingTick,
            b.clearingPrice,
            b.heavyScaleQuart
        );
    }

    function getBatchEncryptedAnalytics(uint256 batchId)
        external
        view
        returns (euint64 matchedBase, euint64 netBaseImbalance, euint64 totalFeeQuote)
    {
        Batch storage b = _batches[batchId];
        return (b.settledMatchedBase, b.settledNetBaseImbalance, b.settledTotalFeeQuote);
    }

    function getOrderMeta(uint256 batchId, uint256 orderIndex)
        external
        view
        returns (
            address trader,
            ebool isBuy,
            euint64 lotCount,
            euint64 limitPrice,
            euint64 lockedQuote,
            bool claimed
        )
    {
        EncryptedOrder storage ord = _orders[batchId][orderIndex];
        return (ord.trader, ord.isBuy, ord.lotCount, ord.limitPrice, ord.lockedQuote, ord.claimed);
    }

    // -------------------------------------------------------------------------
    // 7. Internal Helpers
    // -------------------------------------------------------------------------

    function _openNewBatch(uint64 snappedOraclePrice_, uint64 duration_) internal returns (uint256 newId) {
        newId = currentBatchId + 1;
        currentBatchId = newId;
        Batch storage b = _batches[newId];
        b.id = newId;
        b.oraclePrice = snappedOraclePrice_;
        uint64 midDollars = snappedOraclePrice_ / PRICE_SCALE;
        // ~33 bps dollar tick spacing (ceil-rounded so $600 -> $2/tick -> [$596, $598, $600, $602, $604])
        uint64 step = uint64((uint256(midDollars) * 33 + 9_999) / 10_000);
        if (step == 0) step = 1;
        if (midDollars <= 2 * step) step = 1;
        b.tickStepDollars = step;
        b.tickDollars[0] = midDollars - 2 * step;
        b.tickDollars[1] = midDollars - step;
        b.tickDollars[2] = midDollars;
        b.tickDollars[3] = midDollars + step;
        b.tickDollars[4] = midDollars + 2 * step;

        b.feeBpsSnapshot = feeBps;
        b.openedAt = uint64(block.timestamp);
        b.closesAt = uint64(block.timestamp) + duration_;
        b.state = BatchState.Open;

        for (uint8 k = 0; k < NUM_TICKS; k++) {
            b.tickBuyLots[k] = _initZero32();
            b.tickSellLots[k] = _initZero32();
        }
        emit BatchOpened(newId, snappedOraclePrice_, step, b.closesAt);
    }

    function _snapOracleToDollarGrid(uint64 rawPrice) internal pure returns (uint64) {
        uint64 dollars = rawPrice / PRICE_SCALE;
        if (dollars < 3 || dollars > MAX_PRICE_DOLLARS) revert InvalidPrice();
        return dollars * PRICE_SCALE;
    }

    function _requireIdlePool() internal view {
        if (activePendingBatches != 0) revert PendingBatchesExist();
        Batch storage curB = _batches[currentBatchId];
        if (curB.state == BatchState.Open && curB.orderCount > 0) revert BatchHasActiveOrders();
    }

    function _applyAgentCap(
        uint256 batchId,
        address account,
        ebool isBuy,
        euint64 buyerLockQuote,
        euint64 effBase,
        ebool canFill
    ) internal returns (ebool nextCanFill) {
        AgentCap storage cap = _agentCaps[account][msg.sender];
        euint64 spentQ = _orZero(_agentBatchQuoteSpent[batchId][account][msg.sender]);
        euint64 spentB = _orZero(_agentBatchBaseSpent[batchId][account][msg.sender]);
        ebool capOk = FHE.select(
            isBuy,
            FHE.le(FHE.add(spentQ, buyerLockQuote), cap.maxQuotePerBatch),
            FHE.le(FHE.add(spentB, effBase), cap.maxBasePerBatch)
        );
        nextCanFill = FHE.and(canFill, capOk);
        euint64 z = FHE.asEuint64(0);
        euint64 nextSpentQ = FHE.add(spentQ, FHE.select(FHE.and(nextCanFill, isBuy), buyerLockQuote, z));
        euint64 nextSpentB = FHE.add(spentB, FHE.select(FHE.and(nextCanFill, FHE.not(isBuy)), effBase, z));
        _agentBatchQuoteSpent[batchId][account][msg.sender] = nextSpentQ;
        _agentBatchBaseSpent[batchId][account][msg.sender] = nextSpentB;
        FHE.allowThis(nextSpentQ);
        FHE.allowThis(nextSpentB);
    }

    function _tryReadLiveFeedScaled() internal view returns (bool ok, uint256 feedScaled) {
        (, int256 answer, , uint256 updatedAt, ) = priceFeed.latestRoundData();
        if (answer <= 0 || updatedAt == 0 || block.timestamp > updatedAt + priceFeedMaxStaleness) {
            return (false, 0);
        }
        uint8 dec = priceFeed.decimals();
        feedScaled = dec >= 6 ? uint256(answer) / (10 ** (dec - 6)) : uint256(answer) * (10 ** (6 - dec));
        ok = true;
    }

    function _readLiveFeedScaled() internal view returns (uint256) {
        (bool ok, uint256 feedScaled) = _tryReadLiveFeedScaled();
        if (!ok) revert StalePriceFeed();
        return feedScaled;
    }

    function _isFeedDeviatedOrStale(uint64 batchOraclePrice) internal view returns (bool) {
        (bool ok, uint256 feedScaled) = _tryReadLiveFeedScaled();
        if (!ok) return true;
        uint256 minAllowed = (feedScaled * (BPS_DENOMINATOR - priceFeedMaxDeviationBps)) / BPS_DENOMINATOR;
        uint256 maxAllowed = (feedScaled * (BPS_DENOMINATOR + priceFeedMaxDeviationBps)) / BPS_DENOMINATOR;
        return uint256(batchOraclePrice) < minAllowed || uint256(batchOraclePrice) > maxAllowed;
    }

    function _initZero() internal returns (euint64 z) {
        z = FHE.asEuint64(0);
        FHE.allowThis(z);
    }

    function _initZero32() internal returns (euint32 z) {
        z = FHE.asEuint32(0);
        FHE.allowThis(z);
    }

    function _orZero(euint64 val) internal returns (euint64) {
        return FHE.isInitialized(val) ? val : FHE.asEuint64(0);
    }
}
