// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @notice Local stand-in for Zama's official cUSDCMock. Local chain only; on BSC testnet the pool
///         points at the official token instead.
contract MockCUSDC is ERC7984, ZamaBscConfig {
    constructor() ERC7984("Local confidential USDC", "cUSDC-local", "") {
        require(block.chainid == 31337, "local only");
    }

    function mint(address to, uint64 amount) external {
        _mint(to, FHE.asEuint64(amount));
    }
}
