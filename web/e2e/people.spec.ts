import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { privyEmailLogin, waitForFunds } from "./helpers";
import { installWallet } from "./wallet";

const LENDER = { email: process.env.LENDER_EMAIL!, otp: process.env.LENDER_OTP! };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
const shot = (name: string) => ({ path: `e2e/.results/${name}.png` });

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

async function guest(page: Page) {
  await page.goto("/");
  await page.getByTestId("onboarding-skip").click();
  await page.getByTestId("try-guest").click();
  await waitForFunds(page);
}
async function setName(page: Page, name: string) {
  await page.goto("/me");
  await page.getByTestId("edit-name").click();
  await page.getByTestId("name").fill(name);
  await page.getByTestId("save-name").click();
  await expect(page.getByTestId("edit-name")).toHaveText(name);
}
/** What the server tells this page about a loan, with the page's own sign-in. */
const ask = (page: Page, id: string, t?: string, signedIn = true) =>
  page.evaluate(
    async ([id, t, signedIn]) => {
      const token = signedIn ? JSON.parse(localStorage.getItem("privy:token") ?? "null") : null;
      const res = await fetch("/api/people", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ ids: [id], t }) });
      return ((await res.json()) as { people: Record<string, { borrower: string | null; lender: string | null }> }).people;
    },
    [id, t, signedIn] as const,
  );

test("both people see each other's names, nobody else does, and emails go out once", async ({ browser }) => {
  // ---------- Anna, a guest, gives her name while asking
  const anna = await (await browser.newContext(PHONE)).newPage();
  await guest(anna);
  await anna.getByTestId("go-ask").click();
  await anna.getByTestId("amount").pressSequentially("40");
  await anna.getByTestId("next-1").click();
  await anna.getByTestId("count").fill("2");
  await anna.getByTestId("interval-60").click();
  await anna.getByTestId("next-2").click();
  await anna.getByTestId("next-3").click();
  await anna.getByTestId("note").fill("New laptop");
  await anna.getByTestId("name").fill("anna.com");
  await expect(anna.getByTestId("create")).toBeDisabled();
  await anna.getByTestId("name").fill("Anna Test");
  await anna.waitForTimeout(500);
  await anna.screenshot(shot("50-ask-name"));
  await anna.getByTestId("create").click();
  await anna.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await anna.getByTestId("claim-link").getAttribute("data-url"))!;
  const [, id, t] = /\/a\/(\d+)#t=([\w-]{16})$/.exec(link)!;

  // ---------- somebody guessing loan numbers learns nothing
  const stranger = await (await browser.newContext(PHONE)).newPage();
  await stranger.goto(link.replace(/#.*/, ""));
  await expect(stranger.getByTestId("headline")).toContainText("Can you lend me");
  await guest(stranger);
  expect(await ask(stranger, id)).toEqual({});
  expect(await ask(stranger, id, "x".repeat(16))).toEqual({});
  expect((await ask(stranger, id, t, false))[id].borrower).toBe("Anna Test");

  // ---------- Tom opens the link and sees who's asking
  const tom = await (await browser.newContext(PHONE)).newPage();
  await tom.goto(link);
  await expect(tom.getByTestId("headline")).toContainText("Anna Test asks you for");
  await tom.waitForTimeout(800);
  await tom.screenshot(shot("51-fund-name"));
  await tom.getByTestId("get-started").click();
  await privyEmailLogin(tom, LENDER.email, LENDER.otp);
  await expect(tom.getByTestId("fund")).toBeVisible({ timeout: 60_000 });
  await setName(tom, "Tom Test");
  await expect(tom.getByTestId("reminders")).toContainText(LENDER.email);
  // The test accounts have no real mailbox, so only turn emails on when they go to the local stand-in.
  const wanted = String(!!process.env.MAIL_LOG);
  if ((await tom.getByTestId("reminders").getAttribute("aria-checked")) !== wanted) await tom.getByTestId("reminders").click();
  await expect(tom.getByTestId("reminders")).toHaveAttribute("aria-checked", wanted);
  await tom.waitForTimeout(500);
  await tom.screenshot(shot("52-me-name"));
  await tom.goto(link);
  await tom.getByTestId("fund").click({ timeout: 60_000 });
  await expect(tom.getByTestId("pair")).toHaveText("Anna Test pays you back", { timeout: 120_000 });

  await expect(anna.getByTestId("pair")).toHaveText("You pay Tom Test back", { timeout: 90_000 });
  await anna.waitForTimeout(1000);
  await anna.screenshot(shot("53-running-name"));
  await anna.getByTestId("add-email").click();
  await expect(anna.getByPlaceholder(/email/i).first()).toBeVisible();
  await anna.screenshot(shot("54-add-email"));
  await anna.keyboard.press("Escape");

  await tom.goto("/");
  await expect(tom.getByTestId(`agreement-row-${id}`)).toContainText("Anna Test, New laptop");
  await tom.screenshot(shot("55-home-names"));
  await tom.goto(`/a/${id}`);
  await expect(tom.getByRole("heading", { name: "Fully repaid" })).toBeVisible({ timeout: 240_000 });

  // ---------- only when the mail service is a local stand-in (see e2e/mailbox.mjs)
  const log = process.env.MAIL_LOG;
  if (log) {
    const mails = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []).filter((m) => m.text.includes(`/a/${id}`));
    await expect.poll(() => mails().map((m) => m.subject), { timeout: 60_000 }).toEqual(["Your plan with Anna Test has started", "Anna Test paid everything back"]);
    expect(mails().every((m) => m.to === LENDER.email)).toBe(true);
  }
});

test("a wallet from outside signs once to carry a name, and the name can be changed and removed", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  await installWallet(ctx);
  const page = await ctx.newPage();
  await guest(page);
  await page.goto("/me");
  await page.getByTestId("connect-own").click();
  await page.getByText("Pocket").first().click();
  await expect(page.locator('[data-testid^="wallet-0x"][aria-pressed="true"]')).toContainText("Pocket", { timeout: 30_000 });
  await setName(page, "Balázs K.");
  await page.reload();
  await expect(page.getByTestId("edit-name")).toHaveText("Balázs K.");
  await page.getByTestId("edit-name").click();
  await page.getByTestId("name").fill("");
  await page.getByTestId("save-name").click();
  await expect(page.getByTestId("edit-name")).toHaveText("Add your name");
});
