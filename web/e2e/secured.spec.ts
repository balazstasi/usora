import { expect, test, type Page } from "@playwright/test";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { tusdAbi } from "../src/lib/abi";
import { TOKEN } from "../src/lib/chain";
import { waitForFunds } from "./helpers";
import { installWallet } from "./wallet";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
const shot = (name: string) => ({ path: `e2e/.results/secured-${name}.png` });

// Every open page keeps polling the chain, so don't leave them running for the next test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

/** Sign in to Usora with a wallet of your own, through Privy's real modal. */
async function signInWithWallet(page: Page) {
  await page.getByTestId("get-started").click();
  await page.getByRole("button", { name: /continue with a wallet/i }).click();
  await page.getByRole("button", { name: "Pocket", exact: true }).click();
}

async function start(page: Page) {
  await page.goto("/");
  await page.getByTestId("onboarding-skip").click();
  await expect(page.getByTestId("get-started")).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(500);
}

async function askFor(page: Page, amount: string, options: string[]) {
  await page.getByTestId("go-ask").click();
  await page.getByTestId("amount").pressSequentially(amount);
  await page.getByTestId("next-1").click();
  await page.getByTestId("count").fill("2");
  await page.getByTestId("next-2").click();
  for (const o of options) await page.getByTestId(o).click();
}

test("own wallets, a deposit, a guarantor without an account, and a borrower who stops paying", async ({ browser }) => {
  // ---------- borrower signs in with their own wallet and asks
  const bCtx = await browser.newContext(PHONE);
  const bWallet = await installWallet(bCtx);
  const borrower = await bCtx.newPage();
  await start(borrower);
  await signInWithWallet(borrower);
  await waitForFunds(borrower);
  await askFor(borrower, "40", ["deposit-25", "guarantor-100", "fee-10"]);
  await expect(borrower.getByTestId("safety-hint")).toContainText("$40.00 of $40.00 is covered");
  await borrower.waitForTimeout(500);
  await borrower.screenshot(shot("01-options"));
  await borrower.getByTestId("next-3").click();
  await borrower.getByTestId("note").fill("Bike");
  await expect(borrower.getByTestId("security")).toContainText("$10.00");
  await borrower.waitForTimeout(500);
  await borrower.screenshot(shot("02-review"));
  await borrower.getByTestId("create").click();
  await borrower.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const guarantorLink = (await borrower.getByTestId("guarantor-link").getAttribute("data-url"))!;
  await borrower.waitForTimeout(700);
  await borrower.screenshot(shot("03-share-guarantor"));
  expect(bWallet.sent.length).toBe(2); // approve + request, signed by their own wallet
  const url = guarantorLink.replace("/g/", "/a/");
  console.log("agreement", url);

  // ---------- lender opens the link early: can't send yet
  const lCtx = await browser.newContext(PHONE);
  await installWallet(lCtx);
  const lender = await lCtx.newPage();
  await lender.goto(url);
  await expect(lender.getByTestId("cover")).toContainText("not there yet");
  await signInWithWallet(lender);
  await expect(lender.getByTestId("fund")).toBeDisabled({ timeout: 60_000 });

  // ---------- guarantor: no account, just connects a wallet
  const gCtx = await browser.newContext(PHONE);
  const gWallet = await installWallet(gCtx);
  const guarantor = await gCtx.newPage();
  await guarantor.goto(guarantorLink);
  await expect(guarantor.getByTestId("headline")).toContainText("$40.00");
  await guarantor.waitForTimeout(700);
  await guarantor.screenshot(shot("04-guarantor"));
  await guarantor.getByTestId("connect").click();
  await guarantor.getByRole("button", { name: "Pocket", exact: true }).click();
  await expect(guarantor.getByTestId("lock")).toBeEnabled({ timeout: 60_000 });
  await guarantor.waitForTimeout(500);
  await guarantor.screenshot(shot("05-guarantor-connected"));
  await guarantor.getByTestId("lock").click();
  await expect(guarantor.getByTestId("guaranteed")).toContainText("$40.00 locked", { timeout: 90_000 });
  await guarantor.waitForTimeout(500);
  await guarantor.screenshot(shot("06-guaranteed"));
  expect(gWallet.sent.length).toBe(1);
  expect(await guarantor.evaluate(() => Object.keys(localStorage).some((k) => k === "privy:token"))).toBe(false); // never signed in

  // ---------- lender sends the money
  await expect(borrower.getByTestId("claim-link")).toBeVisible({ timeout: 30_000 });
  await expect(lender.getByTestId("fund")).toBeEnabled({ timeout: 60_000 });
  await lender.waitForTimeout(500);
  await lender.screenshot(shot("07-lender"));
  await lender.getByTestId("fund").click();
  await expect(lender.getByTestId("next-amount")).toHaveText("$20.00", { timeout: 90_000 });
  await expect(lender.getByTestId("locked")).toContainText("$10.00 deposit + $40.00 guarantor");
  await lender.screenshot(shot("08-running"));

  // ---------- borrower empties their wallet through "Move out"
  await borrower.goto("/out");
  await borrower.getByTestId("all").click();
  await borrower.getByTestId("next-1").click();
  await borrower.getByTestId("to").fill("0x000000000000000000000000000000000000dEaD");
  await borrower.getByTestId("send-out").click();
  await expect(borrower.getByTestId("sent")).toBeVisible({ timeout: 60_000 });

  // ---------- every page closed but one that never collects: the money still comes back
  await expect(lender.getByTestId("grace")).toContainText("$2.00 fee", { timeout: 120_000 });
  await lender.screenshot(shot("09-late"));
  await expect(lender.getByText("Fully repaid").first()).toBeVisible({ timeout: 240_000 });
  await lender.waitForTimeout(1500);
  await lender.screenshot(shot("10-repaid"));
  await guarantor.reload();
  await expect(guarantor.getByText("All paid")).toBeVisible({ timeout: 30_000 });

  // ---------- the next lender sees the history
  await borrower.goto("/me");
  await expect(borrower.getByTestId("my-record")).toContainText("0 of 2 payments on time", { timeout: 30_000 });
  await borrower.waitForTimeout(500);
  await borrower.screenshot(shot("11-me"));
});

test("a guarantor pays by plain transfer, like from an exchange", async ({ browser }) => {
  const bCtx = await browser.newContext(PHONE);
  const bWallet = await installWallet(bCtx);
  const borrower = await bCtx.newPage();
  await start(borrower);
  await signInWithWallet(borrower);
  await waitForFunds(borrower);
  await askFor(borrower, "20", ["guarantor-50"]);
  await borrower.getByTestId("next-3").click();
  await borrower.getByTestId("create").click();
  await borrower.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await borrower.getByTestId("guarantor-link").getAttribute("data-url"))!;

  const gCtx = await browser.newContext(PHONE); // no wallet installed at all
  const guarantor = await gCtx.newPage();
  await guarantor.goto(link);
  await guarantor.getByTestId("transfer").click();
  await guarantor.getByTestId("refund").fill(bWallet.address);
  await guarantor.waitForTimeout(400);
  await guarantor.screenshot(shot("12-refund"));
  await guarantor.getByTestId("refund-next").click();
  const to = (await guarantor.getByTestId("pay-to").getAttribute("data-url", { timeout: 30_000 })) as Hex;
  await expect(guarantor.getByTestId("to-send")).toHaveText("$10.00");
  await guarantor.waitForTimeout(700);
  await guarantor.screenshot(shot("13-pay-to"));

  // "the exchange" sends $9 first, then the rest
  const exchange = createWalletClient({ account: privateKeyToAccount(bWallet.pk), chain: baseSepolia, transport: http() });
  const send = (n: bigint) => exchange.writeContract({ address: TOKEN.address, abi: tusdAbi, functionName: "transfer", args: [to, n] });
  await send(9_000000n);
  await expect(guarantor.getByTestId("to-send")).toHaveText("$1.00", { timeout: 60_000 });
  await send(1_000000n);
  await expect(guarantor.getByTestId("guaranteed")).toContainText("$10.00 locked", { timeout: 120_000 });

  // the borrower calls it off, and everyone's money goes back
  await borrower.getByRole("button", { name: "Cancel request" }).click();
  await expect(borrower.getByText("Cancelled").first()).toBeVisible({ timeout: 60_000 });
});

test("a guest switches to their own wallet and lends with a deposit and guarantor required", async ({ browser }) => {
  const lCtx = await browser.newContext(PHONE);
  const lWallet = await installWallet(lCtx);
  const lender = await lCtx.newPage();
  await start(lender);
  await lender.getByTestId("try-guest").click();
  await waitForFunds(lender);
  await lender.goto("/me");
  const own = lender.getByTestId(`wallet-${lWallet.address.toLowerCase()}`);
  await lender.getByTestId("connect-own").click();
  await lender.getByRole("button", { name: "Pocket", exact: true }).click();
  await expect(own).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
  await lender.reload(); // the choice sticks
  await expect(own).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
  await lender.goto("/");
  await waitForFunds(lender);

  await lender.getByTestId("go-new").click();
  await lender.getByTestId("amount").pressSequentially("20");
  await lender.getByTestId("next-1").click();
  await lender.getByTestId("count").fill("1");
  await lender.getByTestId("next-2").click();
  await lender.getByTestId("deposit-25").click();
  await lender.getByTestId("guarantor-50").click();
  await lender.getByTestId("next-3").click();
  await lender.getByTestId("create").click();
  await lender.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await lender.getByTestId("claim-link").getAttribute("data-url"))!;
  expect(lWallet.sent.length).toBe(2); // paid from their own wallet, not the guest one

  const bCtx = await browser.newContext(PHONE);
  await installWallet(bCtx);
  const borrower = await bCtx.newPage();
  await borrower.goto(link);
  await expect(borrower.getByTestId("terms")).toContainText("You lock $5.00 now");
  await signInWithWallet(borrower);
  await expect(borrower.getByRole("button", { name: "Copy guarantor link" })).toBeVisible({ timeout: 60_000 });
  await borrower.waitForTimeout(700);
  await borrower.screenshot(shot("14-borrower-needs-guarantor"));

  const gCtx = await browser.newContext(PHONE);
  await installWallet(gCtx);
  const guarantor = await gCtx.newPage();
  await guarantor.goto(link.replace("/a/", "/g/").replace(/#.*/, ""));
  await guarantor.getByTestId("connect").click();
  await guarantor.getByRole("button", { name: "Pocket", exact: true }).click();
  await guarantor.getByTestId("lock").click({ timeout: 60_000 });
  await expect(guarantor.getByTestId("guaranteed")).toBeVisible({ timeout: 90_000 });

  await borrower.getByTestId("accept").click({ timeout: 60_000 });
  await expect(borrower.getByTestId("locked")).toContainText("$5.00 deposit + $10.00 guarantor", { timeout: 90_000 });
  await expect(borrower.getByText("Fully repaid").first()).toBeVisible({ timeout: 150_000 });
});

test("a wallet that is no longer connected is asked for, never swapped for another", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  await installWallet(ctx);
  const page = await ctx.newPage();
  await start(page);
  await signInWithWallet(page);
  await waitForFunds(page);
  // same session, but the browser no longer has that wallet
  const bare = await browser.newContext({ ...PHONE, storageState: await ctx.storageState() });
  const later = await bare.newPage();
  await later.goto("/me");
  await expect(later.getByTestId("disconnected")).toBeVisible({ timeout: 30_000 });
  await later.screenshot(shot("15-disconnected"));
});
