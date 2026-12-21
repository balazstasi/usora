# Usora

**Lend to people you trust. Get paid back on schedule.**

Send money with a payback plan attached: _"Here's $900, pay me back $990 in 3 monthly installments."_
The other person only receives the money by **accepting the plan on-chain**, which authorises the
contract to collect each installment on its due date. After that the money flows back automatically.

**Live: https://usora-hazel.vercel.app**. Runs on **Base Sepolia** (testnet, test dollars). Sign in with email, Google, an existing
wallet, or as a guest. No crypto knowledge or gas needed.

## How it works

```
 Lender                         Usora contract                      Recipient
   │ approve + create(terms) ──▶ escrows principal
   │ share claim link  ─────────────────────────────────────────────▶ opens link, signs in (Privy)
   │                             ◀── approve(totalRepay) + accept(sig)
   │                             releases principal ───────────────▶ receives money
   │                             every `interval`:
   │ ◀── installment ─────────── collect(id)  (keeper / anyone)  ◀── pulls installment
```

The other way round works too: a borrower **asks** (`request`), which records their promise and authorises
repayment up front. Whoever opens the link and funds it (`fund`) sends the money straight to the borrower,
and the same schedule starts. **Move out** sends any part of your balance to another wallet.

- **Claim links**: the lender's browser generates a throwaway key. Its address is stored in the
  agreement, and the key itself only lives in the link's `#fragment`, so it never reaches a server.
  Accepting requires a signature from that key bound to the caller's address, so a front-runner can't
  reuse it.
- **Accepting = authorising repayment**: `accept` reverts unless the recipient has approved the
  contract for the full `totalRepay`.
- **Collection** is permissionless (`collect`, `collectMany`). It catches up on every missed
  installment the borrower can now afford and never reverts for "can't pay", so keepers can batch safely.
  The borrower can also `payNext` early.
- **Keeper**: `/api/keeper` collects whatever is due. The app calls it whenever someone views an
  agreement with a due payment, and a GitHub Actions schedule calls it every 5 minutes (set the `APP_URL` repo variable to the deployment URL).
- **Gas & test money**: `/api/drip` tops up new wallets with a little Base Sepolia ETH and $1,000 tUSD
  from the relayer wallet, so users never think about gas.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Chain | Base Sepolia | 2s blocks, sub-cent fees, best wallet support (Base Account, Coinbase, MetaMask) |
| Wallets | Privy | Email / Google / guest login with auto-created embedded wallets, or connect your own |
| Contracts | Solidity 0.8 + Foundry | `contracts/src/Usora.sol`, `contracts/src/TestUSD.sol` |
| App | Next.js 16 + viem + React Query | `web/` |
| Hosting | Vercel | API routes for faucet + keeper |

## Deployed contracts (Base Sepolia, chain 84532)

- Usora: [`0xa4F506EFd9461F6D80a721a484C96a73B884CD7d`](https://base-sepolia.blockscout.com/address/0xa4F506EFd9461F6D80a721a484C96a73B884CD7d) (verified)
- TestUSD (tUSD, 6 decimals): [`0x2038523C5928C9e3f5BfFa49C7A055C738654F48`](https://base-sepolia.blockscout.com/address/0x2038523C5928C9e3f5BfFa49C7A055C738654F48) (verified)

## Development

```bash
# contracts
cd contracts && forge test

# app
cd web && cp .env.example .env.local   # fill in values
pnpm install && pnpm dev

# live on-chain test (two throwaway keys + relayer key, 3 one-minute installments)
RELAYER_PRIVATE_KEY=0x… LENDER_PK=0x… BORROWER_PK=0x… pnpm exec tsx scripts/onchain-e2e.ts

# browser end-to-end test with two Privy test accounts (see e2e/run.sh)
./e2e/run.sh https://usora-hazel.vercel.app
```

### Environment

Contract addresses live in `web/src/lib/chain.ts`, next to the ABI.

| Variable | Where | |
| --- | --- | --- |
| `NEXT_PUBLIC_PRIVY_APP_ID` | web | Privy app id |
| `NEXT_PUBLIC_RPC_URL` | web, optional | defaults to `https://sepolia.base.org` |
| `RELAYER_PRIVATE_KEY` | web (server only) | funds gas, mints tUSD, runs the keeper. Must be TestUSD's `minter` |

## Limits of the prototype

Repayment is a promise backed by an on-chain authorisation, not collateral. A borrower can still
empty their wallet or revoke the approval. Missed installments show as **late** and are collected
automatically once funds are back. The money is test dollars, so it cannot be cashed out to a bank or card. Collateral, reputation and real-USDC support are natural next steps.
