import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export async function signClaimRaw(pk: Hex, id: bigint, claimer: Address, usora: Address, chainId = 84532) {
  const inner = keccak256(
    encodeAbiParameters(
      [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "address" }],
      ["usora.claim", BigInt(chainId), usora, id, claimer],
    ),
  );
  return privateKeyToAccount(pk).signMessage({ message: { raw: inner } });
}
