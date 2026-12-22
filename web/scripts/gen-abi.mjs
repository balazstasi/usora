// Regenerates src/lib/abi.ts from the compiled contracts: `forge build` in contracts/, then `node scripts/gen-abi.mjs`.
import { readFileSync, writeFileSync } from "node:fs";

const abi = (name) => {
  const { abi } = JSON.parse(readFileSync(new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8"));
  return JSON.stringify(abi.filter((x) => x.type !== "constructor"), null, 1);
};
writeFileSync(
  new URL("../src/lib/abi.ts", import.meta.url),
  `// Generated from contracts/out by scripts/gen-abi.mjs. Do not edit.
export const usoraAbi = ${abi("Usora")} as const;

export const tusdAbi = ${abi("TestUSD")} as const;
`,
);
