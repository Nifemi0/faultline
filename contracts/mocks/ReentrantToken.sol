// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";
import {MockCUSDC} from "./MockCUSDC.sol";

/// @notice A hostile token for one test: in the middle of a transfer it calls the pool again.
contract ReentrantToken is MockCUSDC {
    bytes private _again;

    function callBack(bytes calldata again) external {
        _again = again;
    }

    function _update(address from, address to, euint64 amount) internal override returns (euint64 sent) {
        sent = super._update(from, to, amount);
        if (_again.length == 0 || msg.sender.code.length == 0) return sent;
        (bool ok, bytes memory why) = msg.sender.call(_again);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(why, 32), mload(why))
            }
        }
    }
}
