// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ZamaBscConfig} from "./ZamaBscConfig.sol";

/**
 * @title ConfidentialAsset
 * @notice OpenZeppelin ERC-7984 confidential fungible token configured for Zama Protocol on
 *         BNB Smart Chain Testnet (e.g., Confidential WBNB `cWBNB` paired with Zama's `cUSDCMock`).
 *         Includes a rate-capped testnet faucet so judges and users can test end-to-end encrypted
 *         flows immediately on BSC Testnet.
 */
contract ConfidentialAsset is ERC7984, ZamaBscConfig, Ownable {
    uint64 public immutable maxFaucetMint;

    error FaucetAmountTooLarge(uint64 requested, uint64 maxAllowed);

    constructor(
        string memory name_,
        string memory symbol_,
        string memory contractURI_,
        uint64 maxFaucetMint_,
        address initialOwner
    ) ERC7984(name_, symbol_, contractURI_) Ownable(initialOwner) {
        maxFaucetMint = maxFaucetMint_;
    }

    /// @notice Testnet faucet minting confidential ERC-7984 balance directly to `msg.sender`.
    function faucetMint(uint64 amount) external returns (euint64 minted) {
        if (amount == 0 || amount > maxFaucetMint) {
            revert FaucetAmountTooLarge(amount, maxFaucetMint);
        }
        minted = _mint(msg.sender, FHE.asEuint64(amount));
    }

    /// @notice Owner mint helper for initial testnet LP liquidity seeding.
    function ownerMint(address to, uint64 amount) external onlyOwner returns (euint64 minted) {
        minted = _mint(to, FHE.asEuint64(amount));
    }
}
