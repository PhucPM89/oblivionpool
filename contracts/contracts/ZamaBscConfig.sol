// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/**
 * @title ZamaBscConfig
 * @notice Configures the Zama FHEVM coprocessor for BNB Smart Chain Testnet (chainId = 97)
 *         using the official Zama Protocol Registry (`zama-ai/protocol-registry/testnet.json`),
 *         while seamlessly falling back to `ZamaConfig.getCoprocessorConfig()` on local Hardhat (31337)
 *         and other Zama-supported networks.
 */
abstract contract ZamaBscConfig {
    /// @dev Official Zama Protocol BSC Testnet addresses (chainId = 97)
    address internal constant BSC_TESTNET_ACL = 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36;
    address internal constant BSC_TESTNET_COPROCESSOR = 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08;
    address internal constant BSC_TESTNET_KMS_VERIFIER = 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB;
    uint256 internal constant ZAMA_TESTNET_PROTOCOL_ID = 10001;

    constructor() {
        if (block.chainid == 97) {
            FHE.setCoprocessor(
                CoprocessorConfig({
                    ACLAddress: BSC_TESTNET_ACL,
                    CoprocessorAddress: BSC_TESTNET_COPROCESSOR,
                    KMSVerifierAddress: BSC_TESTNET_KMS_VERIFIER
                })
            );
        } else {
            FHE.setCoprocessor(ZamaConfig.getEthereumCoprocessorConfig());
        }
    }

    function confidentialProtocolId() public view virtual returns (uint256) {
        if (block.chainid == 97) {
            return ZAMA_TESTNET_PROTOCOL_ID;
        }
        return ZamaConfig.getConfidentialProtocolId();
    }
}
