// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, euint256, externalEuint64, externalEuint256} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Feasibility benchmark. Not part of the product and never deployed.
/// @notice Measures three ways to compute "do two encrypted sets overlap?".
contract GateBench is ZamaBscConfig {
    mapping(uint256 => euint64[]) private _ids;
    mapping(uint256 => euint256) private _bitmap;
    ebool public result;

    function store(uint256 who, externalEuint64[] calldata ids, bytes calldata proof) external {
        delete _ids[who];
        for (uint256 i; i < ids.length; ++i) {
            euint64 v = FHE.fromExternal(ids[i], proof);
            FHE.allowThis(v);
            _ids[who].push(v);
        }
    }

    function storeBitmap(uint256 who, externalEuint256 b, bytes calldata proof) external {
        _bitmap[who] = FHE.fromExternal(b, proof);
        FHE.allowThis(_bitmap[who]);
    }

    /// Hashed identifiers, all-pairs equality between suppliers [from, to).
    function allPairs(uint256 from, uint256 to) external {
        ebool acc;
        bool started;
        for (uint256 i = from; i < to; ++i) {
            for (uint256 j = i + 1; j < to; ++j) {
                ebool o = _overlap(_ids[i], _ids[j]);
                acc = started ? FHE.or(acc, o) : o;
                started = true;
            }
        }
        result = acc;
        FHE.allowThis(acc);
        FHE.allow(acc, msg.sender);
    }

    /// Public catalogue of up to 256 dependencies, one bit each: one AND plus one compare per pair.
    function allPairsBitmap(uint256 from, uint256 to) external {
        ebool acc;
        bool started;
        for (uint256 i = from; i < to; ++i) {
            for (uint256 j = i + 1; j < to; ++j) {
                ebool o = FHE.ne(FHE.and(_bitmap[i], _bitmap[j]), uint256(0));
                acc = started ? FHE.or(acc, o) : o;
                started = true;
            }
        }
        result = acc;
        FHE.allowThis(acc);
        FHE.allow(acc, msg.sender);
    }

    function _overlap(euint64[] storage a, euint64[] storage b) private returns (ebool acc) {
        for (uint256 x; x < a.length; ++x) {
            ebool row;
            for (uint256 y; y < b.length; ++y) {
                ebool e = FHE.eq(a[x], b[y]);
                row = y == 0 ? e : FHE.or(row, e);
            }
            acc = x == 0 ? row : FHE.or(acc, row);
        }
    }
}
