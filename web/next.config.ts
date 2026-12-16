import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@zama-fhe/relayer-sdk", "node-tkms", "node-tfhe"],
};

export default nextConfig;
