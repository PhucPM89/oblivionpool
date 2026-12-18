import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG } from "@/lib/oblivion";
import { createBscProvider, sanitizeRpcError } from "@/lib/bscProvider";

export const dynamic = "force-dynamic";

const ERC7984_VIEW_ABI = [
  "function confidentialBalanceOf(address account) view returns (bytes32)",
  "function isOperator(address holder, address spender) view returns (bool)",
];

export async function GET(req: NextRequest) {
  let provider: ethers.JsonRpcProvider | null = null;
  try {
    const addr = (req.nextUrl.searchParams.get("address") || "").trim();
    if (!ethers.isAddress(addr)) {
      return NextResponse.json({ ok: false, error: "Invalid EVM address." }, { status: 400 });
    }

    provider = createBscProvider();
    const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
    const pool = new ethers.Contract(poolAddr, POOL_ABI, provider);
    const cQuote = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock, ERC7984_VIEW_ABI, provider);
    const cBase = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cBase_cWBNB, ERC7984_VIEW_ABI, provider);

    const [tbnb, vault, cQuoteBal, cBaseBal, quoteOp, baseOp] = await Promise.all([
      provider.getBalance(addr),
      pool.getVaultBalances(addr),
      cQuote.confidentialBalanceOf(addr),
      cBase.confidentialBalanceOf(addr),
      cQuote.isOperator(addr, poolAddr),
      cBase.isOperator(addr, poolAddr),
    ]);

    return NextResponse.json({
      ok: true,
      address: addr,
      tBnbBalance: ethers.formatEther(tbnb),
      vaultHandles: {
        quote: vault.quoteBal,
        base: vault.baseBal,
      },
      walletTokenHandles: {
        cUSDCMock: cQuoteBal,
        cWBNB: cBaseBal,
      },
      operatorsApproved: {
        cUSDCMock: Boolean(quoteOp),
        cWBNB: Boolean(baseOp),
      },
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: sanitizeRpcError(err) }, { status: 500 });
  } finally {
    provider?.destroy();
  }
}
