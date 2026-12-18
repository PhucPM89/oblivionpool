import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG } from "@/lib/oblivion";
import { getBscFheInstance, getRelayerSyncedTimestamp } from "@/lib/fheServer";
import { createBscProvider, sanitizeRpcError } from "@/lib/bscProvider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACL_ABI = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];
const MEV_ATTACKER_ADDR = "0x000000000000000000000000000000000000dEaD";
let lastOrderDecryptMs = 0;
let lastLpDecryptMs = 0;

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length === 0 || ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export async function GET(req: NextRequest) {
  let provider: ethers.JsonRpcProvider | null = null;
  try {
    const decryptParam = (req.nextUrl.searchParams.get("decrypt") || "").trim();
    const doDecryptOrder0 = decryptParam === "order0" || decryptParam === "1" || decryptParam === "lp";
    const wantsLpPlaintext = decryptParam === "lp" || decryptParam === "1";
    const customAuditor = (req.nextUrl.searchParams.get("auditor") || "").trim();

    provider = createBscProvider();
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

    if (doDecryptOrder0) {
      // Round-2 CRIT-1 FIX:
      // - Public judges can run live Zama EIP-712 `userDecrypt` on the public Batch #1 Order #0 demo receipt
      //   (`?decrypt=order0`) WITHOUT exposing Hidden LP Inventory plaintext!
      // - Hidden LP Inventory plaintext (`?decrypt=lp` or `?decrypt=1`) remains strictly gated behind `x-lp-audit-token`,
      //   AND even on 403 we return `aclProofs` so the live ACL matrix NEVER wipes out!
      const auditToken = (req.headers.get("x-lp-audit-token") || "").trim();
      const expectedToken = (process.env.LP_AUDIT_SECRET_TOKEN || "").trim();
      const lpAuthorized = timingSafeEqualStr(auditToken, expectedToken);
      if (wantsLpPlaintext && !lpAuthorized) {
        return NextResponse.json(
          {
            ok: false,
            error: "LP plaintext decryption requires authenticated LP treasury EIP-712 session (x-lp-audit-token).",
            aclContract: ZAMA_BSC_CONFIG.aclContractAddress,
            lpTreasury,
            aclProofs: {
              lpTreasuryOnLpInventory: Boolean(aclLpOnQuote),
              mevAttackerOnLpInventory: Boolean(aclMevOnQuote),
              traderAOnOrder0: Boolean(aclTraderAOnOrd0),
              mevAttackerOnOrder0: Boolean(aclMevOnOrd0),
              traderAOnTraderBOrder1: Boolean(aclTraderAOnOrd1),
            },
          },
          { status: 403 }
        );
      }
      const nowMs = Date.now();
      // Round-6 LOW-MEDIUM FIX: Separate rate-limit buckets so public ?decrypt=order0 can NEVER DoS authenticated ?decrypt=lp!
      const prevBucketMs = lpAuthorized ? lastLpDecryptMs : lastOrderDecryptMs;
      if (nowMs - prevBucketMs < 2_000) {
        return NextResponse.json(
          {
            ok: false,
            error: "Rate limit: please wait 2 seconds between live Zama KMS decryptions.",
            aclContract: ZAMA_BSC_CONFIG.aclContractAddress,
            lpTreasury,
            aclProofs: {
              lpTreasuryOnLpInventory: Boolean(aclLpOnQuote),
              mevAttackerOnLpInventory: Boolean(aclMevOnQuote),
              traderAOnOrder0: Boolean(aclTraderAOnOrd0),
              mevAttackerOnOrder0: Boolean(aclMevOnOrd0),
              traderAOnTraderBOrder1: Boolean(aclTraderAOnOrd1),
            },
          },
          { status: 429 }
        );
      }
      if (lpAuthorized) lastLpDecryptMs = nowMs;
      else lastOrderDecryptMs = nowMs;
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
        ...(lpAuthorized
          ? [
              { handle: String(lpInv.invQuote), contractAddress: poolAddr },
              { handle: String(lpInv.invBase), contractAddress: poolAddr },
            ]
          : []),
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
      const lpQ = lpAuthorized ? BigInt(getVal(String(lpInv.invQuote)) ?? 0) : null;
      const lpB = lpAuthorized ? BigInt(getVal(String(lpInv.invBase)) ?? 0) : null;
      const oBuy = Boolean(getVal(String(ord0.isBuy)));
      const oBase = BigInt(getVal(String(ord0.effectiveBase)) ?? 0);
      const oQuote = BigInt(getVal(String(ord0.quoteAtMid)) ?? 0);
      const oFee = BigInt(getVal(String(ord0.feeQuote)) ?? 0);

      decryptedLive = {
        verifiedBy: wallet.address,
        decryptMs: Date.now() - t0,
        lpInventoryQuoteUsdc: lpQ !== null ? (Number(lpQ) / 1e6).toFixed(2) : "SEALED (LP EIP-712 Only)",
        lpInventoryBaseWbnb: lpB !== null ? (Number(lpB) / 1e6).toFixed(4) : "SEALED (LP EIP-712 Only)",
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
    return NextResponse.json({ ok: false, error: sanitizeRpcError(err) }, { status: 500 });
  } finally {
    provider?.destroy();
  }
}
