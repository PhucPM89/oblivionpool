import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ethers } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
dotenv.config({ path: path.join(REPO_ROOT, "contracts/.env") });

const ZAMA_BSC_TESTNET = {
  chainId: 97,
  gatewayChainId: 10901,
  rpcUrl: process.env.BSC_TESTNET_RPC || "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
  explorerUrl: "https://testnet.bscscan.com",
  relayerUrl: "https://relayer.testnet.zama.org",
  aclHost: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
  coprocessor: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
  kmsVerifier: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
  inputVerifier: "0xDd378841F0125656b97818d9d371e1027Df4c424",
  verifyingContractDecryption: "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478",
  verifyingContractInputVerification: "0x483b9dE06E4E4C7D35CCf5837A1668487406D955",
  usdcMock: "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC",
  cUsdcMock: "0xbD875FBC6048461f703691793049Da082CeF9e78",
};

function loadArtifact(contractPath, contractName) {
  const full = path.join(REPO_ROOT, "contracts/artifacts/contracts", contractPath, `${contractName}.json`);
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY) throw new Error("Missing DEPLOYER_PRIVATE_KEY in contracts/.env");
  const provider = new ethers.JsonRpcProvider(ZAMA_BSC_TESTNET.rpcUrl);
  const deployer = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  const net = await provider.getNetwork();
  const bal = await provider.getBalance(deployer.address);

  console.log("=== OblivionPool v3.2 — BSC Testnet Deployment ===");
  console.log("Chain ID:", net.chainId.toString());
  console.log("Deployer:", deployer.address);
  console.log("Balance: ", ethers.formatEther(bal), "tBNB");
  if (net.chainId !== 97n) throw new Error(`Expected chainId 97, got ${net.chainId}`);

  // Read live Chainlink BNB/USD feed on BSC Testnet so initial price & [75%, 125%] collar track live market!
  const CHAINLINK_BNB_USD = "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526";
  let ORACLE_PRICE = 450_000_000n;
  try {
    const cl = new ethers.Contract(
      CHAINLINK_BNB_USD,
      [
        "function decimals() view returns (uint8)",
        "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
      ],
      provider
    );
    const [rd, dec] = await Promise.all([cl.latestRoundData(), cl.decimals()]);
    const scaled = Number(dec) >= 6 ? BigInt(rd[1]) / 10n ** BigInt(Number(dec) - 6) : BigInt(rd[1]) * 10n ** BigInt(6 - Number(dec));
    if (scaled > 50_000_000n && scaled < 5_000_000_000n) {
      ORACLE_PRICE = scaled;
    }
    console.log("Live Chainlink BNB/USD scaled (6 dec):", ORACLE_PRICE.toString(), `($${(Number(ORACLE_PRICE) / 1e6).toFixed(2)})`);
  } catch (e) {
    console.log("Chainlink fallback price used:", ORACLE_PRICE.toString());
  }

  // 1. Deploy ConfidentialAsset (cWBNB)
  console.log("\n[1/2] Deploying ConfidentialAsset (cWBNB)...");
  const assetArt = loadArtifact("ConfidentialAsset.sol", "ConfidentialAsset");
  const AssetFactory = new ethers.ContractFactory(assetArt.abi, assetArt.bytecode, deployer);
  const cWBNB = await AssetFactory.deploy(
    "Confidential WBNB",
    "cWBNB",
    "https://oblivionpool.vercel.app/metadata/cwbnb.json",
    50_000_000n,
    deployer.address
  );
  const cWbnbTx = cWBNB.deploymentTransaction();
  console.log("  tx sent:", cWbnbTx.hash);
  await cWBNB.waitForDeployment();
  const cWbnbAddr = await cWBNB.getAddress();
  console.log("  cWBNB deployed:", cWbnbAddr);

  // 2. Deploy OblivionPool v3.2 paired with Zama's OFFICIAL cUSDCMock (ERC-7984)
  console.log("\n[2/2] Deploying OblivionPool v3.2 (paired with Zama official cUSDCMock + Chainlink BNB/USD)...");
  const BATCH_DURATION = 3600n;
  const FEE_BPS = 10n; // 0.10%

  const poolArt = loadArtifact("OblivionPool.sol", "OblivionPool");
  const PoolFactory = new ethers.ContractFactory(poolArt.abi, poolArt.bytecode, deployer);
  const pool = await PoolFactory.deploy(
    ZAMA_BSC_TESTNET.cUsdcMock,
    cWbnbAddr,
    ORACLE_PRICE,
    BATCH_DURATION,
    FEE_BPS,
    deployer.address,
    deployer.address
  );
  const poolTx = pool.deploymentTransaction();
  console.log("  tx sent:", poolTx.hash);
  await pool.waitForDeployment();
  const poolAddr = await pool.getAddress();
  console.log("  OblivionPool v3.2 deployed:", poolAddr);

  // Bind on-chain Chainlink BNB/USD price band (+-2.00%, 24h testnet staleness) via onlyLpTreasury!
  const txFeed = await pool.setPriceFeed(CHAINLINK_BNB_USD, 200n, 86400n);
  await txFeed.wait();
  console.log("  Bound on-chain Chainlink BNB/USD priceFeed (+-2% band):", txFeed.hash);

  const outDir = path.join(REPO_ROOT, "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "bscTestnet.json");

  const payload = {
    network: "bscTestnet",
    chainId: 97,
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    lpTreasury: deployer.address,
    zamaProtocol: ZAMA_BSC_TESTNET,
    contracts: {
      usdcMock: ZAMA_BSC_TESTNET.usdcMock,
      cQuote_cUSDCMock: ZAMA_BSC_TESTNET.cUsdcMock,
      cBase_cWBNB: cWbnbAddr,
      oblivionPool: poolAddr,
    },
    deployTxs: {
      cWBNB: cWbnbTx.hash,
      oblivionPool: poolTx.hash,
    },
    initialParams: {
      oraclePrice: ORACLE_PRICE.toString(),
      feeBps: FEE_BPS.toString(),
      batchDurationSeconds: BATCH_DURATION.toString(),
    },
    liveE2E: null,
  };

  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log("\nSaved deployment manifest to:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
