import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG, bscTxUrl } from "@/lib/oblivion";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACL_ABI = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];
let lastGrantMs = 0;

export async function POST(req: NextRequest) {
  try {
    const rawKey = (process.env.RELAYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || "").trim();
    if (!rawKey) {
      return NextResponse.json({ ok: false, error: "Relayer key not configured." }, { status: 503 });
    }
    const now = Date.now();
    if (now - lastGrantMs < 10_000) {
      return NextResponse.json({ ok: false, error: "Rate limit active — wait 10s between ACL grants." }, { status: 429 });
    }

    const body = await req.json();
    const auditor = String(body?.auditorAddress || "").trim();
    const BLOCKED_AUDITORS = new Set([
      ethers.ZeroAddress.toLowerCase(),
      "0x000000000000000000000000000000000000dead",
    ]);
    if (!ethers.isAddress(auditor) || BLOCKED_AUDITORS.has(auditor.toLowerCase())) {
      return NextResponse.json(
        { ok: false, error: "Invalid or protected burn/MEV-probe address rejected (CRITICAL-4 guard)." },
        { status: 400 }
      );
    }
    const targetBatchId = Number(body?.batchId ?? 2);
    if (!Number.isInteger(targetBatchId) || targetBatchId < 2) {
      return NextResponse.json(
        {
          ok: false,
          error: "Batch #1 Order #0 is the immutable MEV-protection reference handle; specify batchId >= 2 for demo audit grants.",
        },
        { status: 400 }
      );
    }
    lastGrantMs = now;

    const provider = new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl);
    const wallet = new ethers.Wallet(rawKey, provider);
    const pool = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.oblivionPool, POOL_ABI, wallet);
    const acl = new ethers.Contract(ZAMA_BSC_CONFIG.aclContractAddress, ACL_ABI, provider);

    // Grant single-order compliance receipt ONLY on batchId >= 2 (NEVER mutates flagship Batch #1 MEV proof!)
    const tx = await pool.grantOrderAuditAccess(targetBatchId, 0, auditor);
    const rcpt = await tx.wait();

    const [ord0, ord1] = await Promise.all([pool.getOrderMeta(targetBatchId, 0), pool.getOrderMeta(1, 1)]);
    const [order0Allowed, order1Allowed] = await Promise.all([
      acl.isAllowed(ord0.isBuy, auditor),
      acl.isAllowed(ord1.isBuy, auditor),
    ]);

    return NextResponse.json({
      ok: true,
      txHash: tx.hash,
      bscScanUrl: bscTxUrl(tx.hash),
      blockNumber: rcpt?.blockNumber ?? null,
      auditor,
      aclVerifiedOnChain: {
        batch1Order0IsBuyAllowed: Boolean(order0Allowed),
        batch1Order1IsBuyAllowed: Boolean(order1Allowed),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
