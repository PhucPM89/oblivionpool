import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG } from "@/lib/oblivion";
import { getBscFheInstance, getRelayerSyncedTimestamp } from "@/lib/fheServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACL_ABI = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];
const MEV_ATTACKER_ADDR = "0x000000000000000000000000000000000000dEaD";

export async function GET(req: NextRequest) {
  try {
    const doDecrypt = req.nextUrl.searchParams.get("decrypt") === "1";
    const customAuditor = (req.nextUrl.searchParams.get("auditor") || "").trim();

    const provider = new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl);
    const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
    const pool = new ethers.Contract(poolAddr, POOL_ABI, provider);
    const acl = new ethers.Contract(ZAMA_BSC_CONFIG.aclContractAddress, ACL_ABI, provider);

    const [lpTreasury, lpInv, ord0, ord1] = await Promise.all([
      pool.lpTreasury(),
      pool.getLpInventoryHandles(),
      pool.getOrderMeta(1, 0),
      pool.getOrderMeta(1, 1),
    ]);

    const [
      aclLpOnQuote,
      aclMevOnQuote,
      aclTraderAOnOrd0,
      aclMevOnOrd0,
      aclTraderAOnOrd1,
    ] = await Promise.all([
      acl.isAllowed(lpInv.invQuote, lpTreasury),
      acl.isAllowed(lpInv.invQuote, MEV_ATTACKER_ADDR),
      acl.isAllowed(ord0.isBuy, ord0.trader),
      acl.isAllowed(ord0.isBuy, MEV_ATTACKER_ADDR),
      acl.isAllowed(ord1.isBuy, ord0.trader),
    ]);

    let customAuditorCheck: { address: string; order0Allowed: boolean; order1Allowed: boolean } | null = null;
    if (customAuditor && ethers.isAddress(customAuditor)) {
      const [a0, a1] = await Promise.all([
        acl.isAllowed(ord0.isBuy, customAuditor),
        acl.isAllowed(ord1.isBuy, customAuditor),
      ]);
      customAuditorCheck = {
        address: customAuditor,
        order0Allowed: Boolean(a0),
        order1Allowed: Boolean(a1),
      };
    }

    let decryptedLive: {
      verifiedBy: string;
      decryptMs: number;
      lpInventoryQuoteUsdc: string;
      lpInventoryBaseWbnb: string;
      order0Direction: string;
      order0BaseWbnb: string;
      order0QuoteMidUsdc: string;
      order0FeeUsdc: string;
    } | null = null;

    if (doDecrypt) {
      // Red-Team v3.0 Fix [HIGH-3]: Never decrypt Hidden LP Inventory plaintext for unauthenticated visitors!
      const auditToken = (req.headers.get("x-lp-audit-token") || "").trim();
      const expectedToken = (process.env.LP_AUDIT_SECRET_TOKEN || "").trim();
      if (!expectedToken || auditToken !== expectedToken) {
        return NextResponse.json(
          {
            ok: false,
            error: "LP plaintext decryption requires authenticated LP treasury EIP-712 session (x-lp-audit-token). Public visitors receive cryptographic ACL boolean proofs only.",
          },
          { status: 403 }
        );
      }
      const rawKey = (process.env.RELAYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || "").trim();
      if (!rawKey) {
        return NextResponse.json({ ok: false, error: "Relayer key not configured for EIP-712 decrypt." }, { status: 503 });
      }
      const t0 = Date.now();
      const wallet = new ethers.Wallet(rawKey);
      const fhe = await getBscFheInstance();
      const kp = fhe.generateKeypair();
      const startTs = await getRelayerSyncedTimestamp();
      const dur = 1;
      const eip712 = fhe.createEIP712(kp.publicKey, [poolAddr], startTs, dur);
      const sig = await wallet.signTypedData(
        eip712.domain,
        { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
        eip712.message
      );

      const pairs = [
        { handle: String(lpInv.invQuote), contractAddress: poolAddr },
        { handle: String(lpInv.invBase), contractAddress: poolAddr },
        { handle: String(ord0.isBuy), contractAddress: poolAddr },
        { handle: String(ord0.effectiveBase), contractAddress: poolAddr },
        { handle: String(ord0.quoteAtMid), contractAddress: poolAddr },
        { handle: String(ord0.feeQuote), contractAddress: poolAddr },
      ];

      const res = await fhe.userDecrypt(
        pairs,
        kp.privateKey,
        kp.publicKey,
        sig.replace(/^0x/, ""),
        [poolAddr],
        wallet.address,
        startTs,
        dur
      );

      const getVal = (h: string) => res[h] ?? res[h.toLowerCase()];
      const lpQ = BigInt(getVal(String(lpInv.invQuote)) ?? 0);
      const lpB = BigInt(getVal(String(lpInv.invBase)) ?? 0);
      const oBuy = Boolean(getVal(String(ord0.isBuy)));
      const oBase = BigInt(getVal(String(ord0.effectiveBase)) ?? 0);
      const oQuote = BigInt(getVal(String(ord0.quoteAtMid)) ?? 0);
      const oFee = BigInt(getVal(String(ord0.feeQuote)) ?? 0);

      decryptedLive = {
        verifiedBy: wallet.address,
        decryptMs: Date.now() - t0,
        lpInventoryQuoteUsdc: (Number(lpQ) / 1e6).toFixed(2),
        lpInventoryBaseWbnb: (Number(lpB) / 1e6).toFixed(4),
        order0Direction: oBuy ? "BUY cWBNB" : "SELL cWBNB",
        order0BaseWbnb: (Number(oBase) / 1e6).toFixed(4),
        order0QuoteMidUsdc: (Number(oQuote) / 1e6).toFixed(2),
        order0FeeUsdc: (Number(oFee) / 1e6).toFixed(2),
      };
    }

    return NextResponse.json({
      ok: true,
      aclContract: ZAMA_BSC_CONFIG.aclContractAddress,
      lpTreasury,
      aclProofs: {
        lpTreasuryOnLpInventory: Boolean(aclLpOnQuote),
        mevAttackerOnLpInventory: Boolean(aclMevOnQuote),
        traderAOnOrder0: Boolean(aclTraderAOnOrd0),
        mevAttackerOnOrder0: Boolean(aclMevOnOrd0),
        traderAOnTraderBOrder1: Boolean(aclTraderAOnOrd1),
      },
      customAuditorCheck,
      decryptedLive,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
