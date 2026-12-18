import { NextRequest } from "next/server";
import { ethers } from "ethers";
import { ZAMA_BSC_CONFIG } from "@/lib/oblivion";

export function createBscProvider(): ethers.JsonRpcProvider {
  return new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl, ZAMA_BSC_CONFIG.chainId, {
    staticNetwork: true,
  });
}

export function sanitizeRpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const cleaned = raw
    .replace(/https?:\/\/[^\s"'`)]+/gi, "[rpc-endpoint]")
    .replace(/[a-fA-F0-9]{64}/g, "[hex-redacted]");
  return cleaned.length > 260 ? cleaned.slice(0, 260) + "…" : cleaned;
}

export function isAllowedPostOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // allow server-to-server / curl / CLI checks
  const host = req.headers.get("host") || "";
  try {
    const parsed = new URL(origin);
    if (parsed.host === host) return true;
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return true;
    if (parsed.hostname === "oblivionpool.vercel.app" || parsed.hostname.endsWith(".vercel.app")) return true;
    return false;
  } catch {
    return false;
  }
}
