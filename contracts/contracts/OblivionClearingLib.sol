// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint32, euint64} from "@fhevm/solidity/lib/FHE.sol";

/**
 * @title OblivionClearingLib — Homomorphic O(5) Call-Auction Engine, Avellaneda-Stoikov Skew & VPIN LVR Defense
 * @notice Executed via DELEGATECALL from `OblivionPool` (preserving `address(this)` for Zama ACL).
 */
library OblivionClearingLib {
    uint8 internal constant NUM_TICKS = 5;

    function computePackedClearingOutcome(
        euint32[NUM_TICKS] memory tickBuyLots,
        euint32[NUM_TICKS] memory tickSellLots,
        euint64 lpInventoryBase,
        euint64 lpInventoryQuote,
        euint32 encryptedVpinRegime,
        uint64 topTickDollars,
        uint64 lotQuarterBase,
        uint64 maxBatchQ
    ) public returns (euint8 packedOutcome) {
        euint32 lpBaseCapQ = FHE.asEuint32(FHE.min(FHE.div(lpInventoryBase, lotQuarterBase), maxBatchQ));
        euint32 lpQuoteCapQ = FHE.asEuint32(
            FHE.min(FHE.div(lpInventoryQuote, lotQuarterBase * topTickDollars), maxBatchQ)
        );
        // v6.0 Homomorphic VPIN Adverse-Selection Auto-Defense: >=2 consecutive toxic batches halves LP exposure!
        ebool highToxicity = FHE.ge(encryptedVpinRegime, FHE.asEuint32(2));
        // Encrypted Avellaneda-Stoikov LP inventory skew (true if LP holds excess base vs quote value)
        ebool lpBaseHeavy = FHE.gt(lpBaseCapQ, lpQuoteCapQ);

        euint32 bestScore = FHE.asEuint32(0);
        euint8 bestTick = FHE.asEuint8(2);
        euint8 bestAlpha = FHE.asEuint8(0);

        for (uint8 k = 0; k < NUM_TICKS; k++) {
            (euint8 alphaK, euint32 clearedQVolK) = _evaluateTickClearing(
                tickBuyLots[k],
                tickSellLots[k],
                lpBaseCapQ,
                lpQuoteCapQ,
                highToxicity
            );
            euint32 skewBonus = FHE.select(
                lpBaseHeavy,
                FHE.asEuint32(uint32(NUM_TICKS - 1 - k)),
                FHE.asEuint32(uint32(k))
            );
            euint32 scoreK = FHE.select(
                FHE.gt(alphaK, 0),
                FHE.add(FHE.shl(clearedQVolK, 3), skewBonus),
                FHE.asEuint32(0)
            );
            ebool better = FHE.gt(scoreK, bestScore);
            bestScore = FHE.select(better, scoreK, bestScore);
            bestTick = FHE.select(better, FHE.asEuint8(k), bestTick);
            bestAlpha = FHE.select(better, alphaK, bestAlpha);
        }

        packedOutcome = FHE.or(FHE.shl(bestTick, 3), bestAlpha);
    }

    function updateEncryptedVpin(
        euint32 curVpin,
        euint64 netQLots,
        euint64 totalQLots
    ) public returns (euint32 nextVpin) {
        // Toxic flow iff 2 * netQLots > totalQLots (>50% imbalance, zero FHE.div!)
        ebool isToxic = FHE.gt(FHE.add(netQLots, netQLots), totalQLots);
        euint32 one32 = FHE.asEuint32(1);
        euint32 vpinUp = FHE.select(FHE.ge(curVpin, FHE.asEuint32(3)), FHE.asEuint32(3), FHE.add(curVpin, one32));
        euint32 vpinDown = FHE.select(FHE.gt(curVpin, 0), FHE.sub(curVpin, one32), FHE.asEuint32(0));
        nextVpin = FHE.select(isToxic, vpinUp, vpinDown);
    }

    function _evaluateTickClearing(
        euint32 buyLots,
        euint32 sellLots,
        euint32 lpBaseCapQ,
        euint32 lpQuoteCapQ,
        ebool highToxicity
    ) internal returns (euint8 bestAlpha, euint32 bestClearedQVol) {
        ebool origBuyDom = FHE.ge(buyLots, sellLots);
        euint32 heavy = FHE.select(origBuyDom, buyLots, sellLots);
        euint32 light = FHE.select(origBuyDom, sellLots, buyLots);
        ebool hasVolume = FHE.gt(heavy, 0);

        euint32 lpCapHeavy = FHE.select(origBuyDom, lpBaseCapQ, lpQuoteCapQ);
        euint32 lpCapLight = FHE.select(origBuyDom, lpQuoteCapQ, lpBaseCapQ);

        euint32 heavy4 = FHE.shl(heavy, 2);
        euint32 light4 = FHE.shl(light, 2);
        euint32 heavy2 = FHE.shl(heavy, 1);

        ebool dom1 = FHE.ge(heavy, light4);
        euint32 net1 = FHE.select(dom1, FHE.sub(heavy, light4), FHE.sub(light4, heavy));
        net1 = FHE.select(highToxicity, FHE.shl(net1, 1), net1);
        ebool ok1 = FHE.and(hasVolume, FHE.le(net1, FHE.select(dom1, lpCapHeavy, lpCapLight)));
        bestAlpha = FHE.select(ok1, FHE.asEuint8(1), FHE.asEuint8(0));
        bestClearedQVol = FHE.select(ok1, FHE.add(heavy, light4), FHE.asEuint32(0));

        ebool dom2 = FHE.ge(heavy2, light4);
        euint32 net2 = FHE.select(dom2, FHE.sub(heavy2, light4), FHE.sub(light4, heavy2));
        net2 = FHE.select(highToxicity, FHE.shl(net2, 1), net2);
        ebool ok2 = FHE.and(hasVolume, FHE.le(net2, FHE.select(dom2, lpCapHeavy, lpCapLight)));
        bestAlpha = FHE.select(ok2, FHE.asEuint8(2), bestAlpha);
        bestClearedQVol = FHE.select(ok2, FHE.add(heavy2, light4), bestClearedQVol);

        euint32 net4 = FHE.sub(heavy4, light4);
        net4 = FHE.select(highToxicity, FHE.shl(net4, 1), net4);
        ebool ok4 = FHE.and(hasVolume, FHE.le(net4, lpCapHeavy));
        bestAlpha = FHE.select(ok4, FHE.asEuint8(4), bestAlpha);
        bestClearedQVol = FHE.select(ok4, FHE.add(heavy4, light4), bestClearedQVol);
    }
}
