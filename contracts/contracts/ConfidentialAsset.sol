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
    uint64 public constant FAUCET_COOLDOWN = 1 hours;
    mapping(address => uint64) public lastFaucetAt;

    error FaucetAmountTooLarge(uint64 requested, uint64 maxAllowed);
    error FaucetCooldownActive(uint64 nextAllowedAt);

    constructor(
        string memory name_,
        string memory symbol_,
        string memory contractURI_,
        uint64 maxFaucetMint_,
        address initialOwner
    ) ERC7984(name_, symbol_, contractURI_) Ownable(initialOwner) {
        maxFaucetMint = maxFaucetMint_;
    }

    /// @notice Rate-capped testnet faucet (1-hour per-address cooldown) minting ERC-7984 balance to `msg.sender`.
    function faucetMint(uint64 amount) external returns (euint64 minted) {
        if (amount == 0 || amount > maxFaucetMint) {
            revert FaucetAmountTooLarge(amount, maxFaucetMint);
        }
        uint64 prev = lastFaucetAt[msg.sender];
        if (prev != 0 && block.timestamp < prev + FAUCET_COOLDOWN) {
            revert FaucetCooldownActive(prev + FAUCET_COOLDOWN);
        }
        lastFaucetAt[msg.sender] = uint64(block.timestamp);
        minted = _mint(msg.sender, FHE.asEuint64(amount));
    }

    /// @notice Owner mint helper for initial testnet LP liquidity seeding.
    function ownerMint(address to, uint64 amount) external onlyOwner returns (euint64 minted) {
        minted = _mint(to, FHE.asEuint64(amount));
    }
}
