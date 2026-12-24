// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// Is the network computing? Each result depends on nothing outside its own transaction.
contract Probe is ZamaMultiChainConfig {
    mapping(address => euint64[3]) private _out;

    function run(externalEuint64 a, externalEuint64 b, bytes calldata proof) external {
        euint64 x = FHE.fromExternal(a, proof);
        euint64 y = FHE.fromExternal(b, proof);
        _keep(0, FHE.add(x, y));
        _keep(1, FHE.select(FHE.eq(x, y), x, FHE.asEuint64(0)));
        _keep(2, FHE.asEuint64(7));
    }

    function results(address who) external view returns (euint64[3] memory) {
        return _out[who];
    }

    function _keep(uint256 i, euint64 v) private {
        _out[msg.sender][i] = v;
        FHE.allowThis(v);
        FHE.allow(v, msg.sender);
    }
}
