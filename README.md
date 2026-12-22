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
  contract for everything the plan could cost (`totalRepay` plus late fees).
- **Unanswered** offers and requests expire after 14 days and everyone gets their own money back.

### If the borrower doesn't pay

A plan can be backed in three optional ways, chosen when it is made:

| | Who locks money | When | |
| --- | --- | --- | --- |
| **Deposit** | the borrower | when asking (or accepting) | returned when repaid or cancelled |
| **Guarantor** | a friend | before the money can move | what's left is returned when repaid |
| **Late fee** | nobody | | a flat extra per payment still unpaid after the grace period |

When a payment fails, the contract records the miss and a grace period starts (one interval, at most 3 days).
After that it takes the payment from the borrower's wallet, then the deposit, then the guarantor. The clock only
starts once the miss is recorded, so a slow keeper can never cost anyone a fee.

Only locked money is a guarantee. The part of `totalRepay` not covered by deposit + guarantor is a promise, and the
app says so to the lender. Each borrower also has an on-chain record (payments on time / late), and somebody who is
late on one plan can't start another from that wallet.

**Guarantors need no account.** Their link (`/g/<id>`) works without signing in. They either connect any wallet, or
send USDC from an exchange to an address made for them: `guaranteeAddress(id, refundTo)`, a CREATE2 address that
encodes where the money goes back to. They can back out until the loan starts. A payment that is too small waits for the
rest; anything extra or too late is sent back.

### What makes payments happen automatically

A contract can't act on its own, so somebody has to call it when a payment is due. Anyone may (`collect`,
`collectMany`): the contract only ever moves money that is due, so this needs trust in nobody.

1. **A durable timer per plan** (`web/src/workflows/keeper.ts`, [Vercel Workflow](https://vercel.com/docs/workflows)). It sleeps until the
   next due date, collects, and repeats until the plan is repaid. It survives restarts and deploys. If the borrower
   can't pay it tries again every minute at first, slowing down to every 6 hours.
2. **A daily sweep** (`web/vercel.json` cron → `GET /api/keeper`) collects anything missed, refunds expired offers and
   restarts missing timers.
3. **Backups**: opening a plan in the app collects what's due, and a GitHub Actions schedule calls the sweep too. GitHub's
   schedule is best effort and can't be relied on alone.

### Names and emails

Money and plans live in the contract. Names, verified email addresses and the list of sent emails live in a small
Postgres database (`web/db/schema.sql`). Without a database or mail key those features switch off and everything else works.

- **Names** are picked by people themselves and not checked, so the wallet address stays visible next to a request.
  Loans are public and numbered, so the server only gives names to the two people in a loan, or to somebody with the link
  they shared (its `t=` part). A wallet needs proof of ownership: known to Privy, or one signature.
- **Emails** go to addresses Privy has verified: plan started, payment due within a day, payment received, payment late, all
  paid. The plan timer sends them, each one once, and the daily sweep retries what failed. Plans that run in minutes only
  send start, first late payment and end. What to send is decided in `web/src/lib/notices.ts`. People turn them off under "You".

The relayer wallet pays the network fee for these calls. **If it runs out of ETH, collection stops**, so keep it topped up.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Chain | Base Sepolia | 2s blocks, sub-cent fees, best wallet support (Base Account, Coinbase, MetaMask) |
| Wallets | Privy | Email / Google / guest login with auto-created embedded wallets, or connect your own (browser extension, Coinbase, WalletConnect) |
| Contracts | Solidity 0.8 + Foundry | `contracts/src/Usora.sol`, `contracts/src/TestUSD.sol` |
| App | Next.js 16 + viem + React Query | `web/` |
| Database | Neon Postgres | Free, and wakes up by itself after a quiet period |
| Email | AgentMail | Free for 100 emails a day, works without an own domain |
| Hosting | Vercel | API routes, Workflow timers, daily cron |

## Deployed contracts (Base Sepolia, chain 84532)

- Usora: [`0xb5Ba258C4e91721698A2465a6AAa097a88199cA0`](https://base-sepolia.blockscout.com/address/0xb5Ba258C4e91721698A2465a6AAa097a88199cA0) (verified)
- TestUSD (tUSD, 6 decimals): [`0x2038523C5928C9e3f5BfFa49C7A055C738654F48`](https://base-sepolia.blockscout.com/address/0x2038523C5928C9e3f5BfFa49C7A055C738654F48) (verified)

## Development

```bash
# contracts
cd contracts && forge test

# app
cd web && cp .env.example .env.local   # fill in values
pnpm install && pnpm dev

# unit tests
pnpm test

# names and emails (optional): any Postgres
DATABASE_URL=postgres://… pnpm db:push

# live backend test with throwaway wallets: the app's own timers have to collect everything
APP_URL=http://localhost:3077 pnpm exec tsx scripts/onchain-e2e.ts

# browser end-to-end tests with two Privy test accounts and injected wallets (see e2e/run.sh)
./e2e/run.sh http://localhost:3077

# after changing a contract
(cd ../contracts && forge build) && node scripts/gen-abi.mjs
```

### Environment

Networks and contract addresses live in `web/src/lib/chain.ts`, next to the ABI.

| Variable | Where | |
| --- | --- | --- |
| `NEXT_PUBLIC_PRIVY_APP_ID` | web | Privy app id |
| `NEXT_PUBLIC_NETWORK` | web, optional | `base-sepolia` (default) or `base` for real money |
| `NEXT_PUBLIC_RPC_URL` | web, optional | defaults to Base's public RPC, which is rate limited |
| `DATABASE_URL` | web (server only), optional | Postgres for names and emails. Run `pnpm db:push` after changing the schema |
| `LINK_SECRET` | web (server only), optional | any random string. Lets shared links show your name; changing it hides names on old links |
| `AGENTMAIL_API_KEY`, `MAIL_INBOX` | web (server only), optional | key and sender address for emails |
| `RELAYER_PRIVATE_KEY` | web (server only) | funds gas and runs the keeper. On testnet it must be TestUSD's `minter` |

## Switching to real money

1. Create a **new** relayer key and send it a little ETH on Base (about $10). Don't reuse the testnet key.
2. Deploy: `cd contracts && forge script script/Deploy.s.sol --rpc-url https://mainnet.base.org --account <keystore> --broadcast --verify`.
   It uses Circle's USDC on Base.
3. Put the address in `NETWORKS.base.usora` in `web/src/lib/chain.ts`.
4. On Vercel set `NEXT_PUBLIC_NETWORK=base`, `RELAYER_PRIVATE_KEY`, and `NEXT_PUBLIC_RPC_URL` to an RPC of your own.
5. In the Privy dashboard, use a production app and allow only your own domain.

That turns off the faucet, guest accounts and minute-long plans, and "Add money" shows a USDC address instead.

## Limits

- The contract has tests but **no independent audit**, and it can't be changed or paused once deployed. Keep amounts small.
- Late payments are only fully covered up to the locked amounts. A borrower can empty their wallet or revoke the approval.
- Deposits are in the same dollars as the loan. ETH or other assets as collateral are not supported.
- The track record belongs to a wallet, and people can make a new wallet.
- Emails come from a shared `agentmail.to` address, so some may land in spam. An own domain fixes that.
- One currency on one chain. Lending with interest and collecting debts is regulated in most countries.
