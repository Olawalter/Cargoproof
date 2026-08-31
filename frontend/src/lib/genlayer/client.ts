"use client";

import { studionet } from "genlayer-js/chains";

export const CHAIN = studionet;
export const CHAIN_ID = CHAIN.id;
export const CHAIN_HEX = `0x${CHAIN.id.toString(16)}` as `0x${string}`;
export const CHAIN_NAME = CHAIN.name;
export const CHAIN_RPC = CHAIN.rpcUrls.default.http[0];

export const ADD_CHAIN_PARAMS = {
  chainId: CHAIN_HEX,
  chainName: CHAIN_NAME,
  rpcUrls: [CHAIN_RPC],
  nativeCurrency: {
    name: CHAIN.nativeCurrency.name,
    symbol: CHAIN.nativeCurrency.symbol,
    decimals: CHAIN.nativeCurrency.decimals,
  },
  blockExplorerUrls: [
    (
      process.env.NEXT_PUBLIC_GENLAYER_EXPLORER_URL ||
      CHAIN.blockExplorers?.default?.url ||
      ""
    ).replace(/\/+$/, ""),
  ].filter(Boolean),
};

export function getStudioUrl(): string {
  return process.env.NEXT_PUBLIC_GENLAYER_RPC_URL || CHAIN_RPC;
}

export function getContractAddress(): string {
  return process.env.NEXT_PUBLIC_CONTRACT_ADDRESS || "";
}
