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
  rpcUrl: "https://bsc-testnet-rpc.publicnode.com",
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
const CHAINLINK_BNB_USD = "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526";
const EXISTING_CWBNB = "0xAbc71D1B29Bbe3f679b2e2b61Fb9EfA907137840";

function loadArtifact(contractPath, contractName) {
  const full = path.join(REPO_ROOT, "contracts/artifacts/contracts", contractPath, `${contractName}.json`);
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY) throw new Error("Missing DEPLOYER_PRIVATE_KEY in contracts/.env");
  const provider = new ethers.JsonRpcProvider(ZAMA_BSC_TESTNET.rpcUrl);
  const deployer = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  const balBefore = await provider.getBalance(deployer.address);
  console.log("=== OblivionPool v7.0 — BSC Testnet Deployment ===");
  console.log("Deployer:", deployer.address, "| Balance:", ethers.formatEther(balBefore), "tBNB");

  const cl = new ethers.Contract(
    CHAINLINK_BNB_USD,
    [
      "function decimals() view returns (uint8)",
      "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
    ],
    provider
  );
  const [rd, dec] = await Promise.all([cl.latestRoundData(), cl.decimals()]);
  const rawScaled =
    Number(dec) >= 6
      ? BigInt(rd[1]) / 10n ** BigInt(Number(dec) - 6)
      : BigInt(rd[1]) * 10n ** BigInt(6 - Number(dec));
  const snappedOracle = (rawScaled / 1_000_000n) * 1_000_000n;
  console.log("Live Chainlink BNB/USD:", rawScaled.toString(), "-> Snapped dollar grid:", snappedOracle.toString());

  const libArt = loadArtifact("OblivionClearingLib.sol", "OblivionClearingLib");
  const lib = await new ethers.ContractFactory(libArt.abi, libArt.bytecode, deployer).deploy();
  const libTx = lib.deploymentTransaction();
  await lib.waitForDeployment();
  const libAddr = await lib.getAddress();
  console.log("OblivionClearingLib v7.0 deployed:", libAddr, "tx:", libTx.hash);

  const poolArt = loadArtifact("OblivionPool.sol", "OblivionPool");
  // Link OblivionClearingLib placeholder in bytecode
  const cleanLib = libAddr.toLowerCase().replace(/^0x/, "");
  const linkedBytecode = poolArt.bytecode.replace(/__\$[0-9a-fA-F]{34}\$__/g, cleanLib);
  const PoolFactory = new ethers.ContractFactory(poolArt.abi, linkedBytecode, deployer);
  const pool = await PoolFactory.deploy(
    ZAMA_BSC_TESTNET.cUsdcMock,
    EXISTING_CWBNB,
    snappedOracle,
    3600n,
    10n, // 0.10% Z-linear base fee step (+0..+30 bps dynamic VPIN LVR surge!)
    deployer.address,
    deployer.address
  );
  const deployTx = pool.deploymentTransaction();
  console.log("OblivionPool v7.0 deploy tx:", deployTx.hash);
  await pool.waitForDeployment();
  const poolAddr = await pool.getAddress();
  console.log("OblivionPool v7.0 deployed:", poolAddr);

  const txFeed = await pool.setPriceFeed(CHAINLINK_BNB_USD, 200n, 86400n);
  await txFeed.wait();
  console.log("Bound Chainlink BNB/USD priceFeed tx:", txFeed.hash);

  const ticks = await pool.getBatchTickPrices(1);
  const protoId = await pool.confidentialProtocolId();
  console.log("Batch #1 5-tick call auction grid:", ticks.map((t) => "$" + (Number(t) / 1e6).toFixed(2)).join(", "));
  console.log("Zama confidentialProtocolId():", protoId.toString());

  const manifest = {
    network: "bscTestnet",
    chainId: 97,
    version: "7.0.0",
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    lpTreasury: deployer.address,
    zamaProtocol: ZAMA_BSC_TESTNET,
    contracts: {
      usdcMock: ZAMA_BSC_TESTNET.usdcMock,
      cQuote_cUSDCMock: ZAMA_BSC_TESTNET.cUsdcMock,
      cBase_cWBNB: EXISTING_CWBNB,
      oblivionClearingLib: libAddr,
      oblivionPool: poolAddr,
      chainlinkBnbUsd: CHAINLINK_BNB_USD,
    },
    deployTxs: {
      oblivionClearingLibV7: libTx.hash,
      oblivionPoolV7: deployTx.hash,
      bindChainlinkFeed: txFeed.hash,
    },
    initialParams: {
      oraclePrice: snappedOracle.toString(),
      tickPrices: ticks.map((t) => t.toString()),
      feeBps: "10",
      batchDurationSeconds: "3600",
      confidentialProtocolId: protoId.toString(),
    },
  };
  fs.writeFileSync(path.join(REPO_ROOT, "deployments/bscTestnet.json"), JSON.stringify(manifest, null, 2));
  const balAfter = await provider.getBalance(deployer.address);
  console.log("Gas spent:", ethers.formatEther(balBefore - balAfter), "tBNB | Remaining:", ethers.formatEther(balAfter));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
