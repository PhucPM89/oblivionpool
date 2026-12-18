import { ZAMA_BSC_CONFIG } from "@/lib/oblivion";

export interface FheNodeInstance {
  createEncryptedInput: (
    contractAddr: string,
    userAddr: string
  ) => {
    addBool: (v: boolean) => {
      add64: (v: bigint) => {
        add64: (v: bigint) => {
          encrypt: () => Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }>;
        };
      };
    };
  };
  publicDecrypt: (handles: string[]) => Promise<{
    clearValues: Record<string, bigint | boolean | string>;
    decryptionProof: string;
  }>;
  generateKeypair: () => { publicKey: string; privateKey: string };
  createEIP712: (
    publicKey: string,
    contractAddresses: string[],
    startTimestamp: number,
    durationDays: number
  ) => {
    domain: Record<string, unknown>;
    types: { UserDecryptRequestVerification: Array<{ name: string; type: string }> };
    message: Record<string, unknown>;
  };
  userDecrypt: (
    handleContractPairs: Array<{ handle: string; contractAddress: string }>,
    privateKey: string,
    publicKey: string,
    signature: string,
    contractAddresses: string[],
    userAddress: string,
    startTimestamp: number,
    durationDays: number
  ) => Promise<Record<string, bigint | boolean | string>>;
}

let cachedInstance: FheNodeInstance | null = null;
let cachedInstancePromise: Promise<FheNodeInstance> | null = null;

export async function getBscFheInstance(): Promise<FheNodeInstance> {
  if (cachedInstance) return cachedInstance;
  if (!cachedInstancePromise) {
    cachedInstancePromise = (async () => {
      const { createInstance } = await import("@zama-fhe/relayer-sdk/node");
      const inst = await createInstance({
        aclContractAddress: ZAMA_BSC_CONFIG.aclContractAddress,
        kmsContractAddress: ZAMA_BSC_CONFIG.kmsContractAddress,
        inputVerifierContractAddress: ZAMA_BSC_CONFIG.inputVerifierContractAddress,
        verifyingContractAddressDecryption: ZAMA_BSC_CONFIG.verifyingContractAddressDecryption,
        verifyingContractAddressInputVerification: ZAMA_BSC_CONFIG.verifyingContractAddressInputVerification,
        chainId: ZAMA_BSC_CONFIG.chainId,
        gatewayChainId: ZAMA_BSC_CONFIG.gatewayChainId,
        network: ZAMA_BSC_CONFIG.rpcUrl,
        relayerUrl: ZAMA_BSC_CONFIG.relayerUrl,
      });
      cachedInstance = inst as unknown as FheNodeInstance;
      return cachedInstance;
    })().catch((err) => {
      cachedInstancePromise = null;
      throw err;
    });
  }
  return cachedInstancePromise;
}

export async function getRelayerSyncedTimestamp(): Promise<number> {
  try {
    const head = await fetch(ZAMA_BSC_CONFIG.relayerUrl, { method: "HEAD", cache: "no-store" });
    const d = head.headers.get("date");
    if (d) {
      const ms = Date.parse(d);
      if (Number.isFinite(ms)) return Math.floor(ms / 1000) - 60;
    }
  } catch {
    // Fallback to local UTC minus 60s
  }
  return Math.floor(Date.now() / 1000) - 60;
}
