import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG, bscTxUrl } from "@/lib/oblivion";
import { createBscProvider, isAllowedPostOrigin, sanitizeRpcError } from "@/lib/bscProvider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACL_ABI = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];
let lastGrantMs = 0;

export async function POST(req: NextRequest) {
  let provider: ethers.JsonRpcProvider | null = null;
  try {
    if (!isAllowedPostOrigin(req)) {
      return NextResponse.json({ ok: false, error: "Forbidden cross-origin request." }, { status: 403 });
    }
    const rawKey = (process.env.RELAYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || "").trim();
    if (!rawKey) {
      return NextResponse.json({ ok: false, error: "Relayer key not configured." }, { status: 503 });
    }
    const now = Date.now();
    if (now - lastGrantMs < 10_000) {
      return NextResponse.json({ ok: false, error: "Rate limit active — wait 10s between ACL grants." }, { status: 429 });
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON request body." }, { status: 400 });
    }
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
    // Round-3 MED-1 FIX: Restrict public compliance demo grant strictly to verified demo Batch #1 Order #0
    const targetBatchId = 1;
    lastGrantMs = now;

    provider = createBscProvider();
    const wallet = new ethers.Wallet(rawKey, provider);
    const pool = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.oblivionPool, POOL_ABI, wallet);
    const acl = new ethers.Contract(ZAMA_BSC_CONFIG.aclContractAddress, ACL_ABI, provider);

    // Round-2 HIGH-1 FIX: Grant single-order compliance receipt on relayer's own Order #0
    // (0x...dEaD MEV probe address is strictly rejected above so MEV-block ACL proofs remain immutable!).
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
      batchId: targetBatchId,
      orderIndex: 0,
      auditor,
      aclVerifiedOnChain: {
        batch1Order0IsBuyAllowed: Boolean(order0Allowed),
        batch1Order1IsBuyAllowed: Boolean(order1Allowed),
      },
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: sanitizeRpcError(err) }, { status: 500 });
  } finally {
    provider?.destroy();
  }
}
