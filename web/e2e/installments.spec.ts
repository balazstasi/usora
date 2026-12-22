import { expect, test } from "@playwright/test";
import { onboard, privyEmailLogin, waitForFunds } from "./helpers";

const LENDER = { email: process.env.LENDER_EMAIL!, otp: process.env.LENDER_OTP! };
const BORROWER = { email: process.env.BORROWER_EMAIL!, otp: process.env.BORROWER_OTP! };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
const shot = (name: string) => ({ path: `e2e/.results/${name}.png` });

// Every open page keeps polling the chain, so don't leave them running for the next test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

test("send with a payback plan, accept via link, installments come back automatically", async ({ browser }) => {
  // ---------- lender
  const lenderCtx = await browser.newContext(PHONE);
  const lender = await lenderCtx.newPage();
  await lender.goto("/");
  await onboard(lender, shot);
  await lender.getByTestId("get-started").click();
  await privyEmailLogin(lender, LENDER.email, LENDER.otp);
  await waitForFunds(lender);
  await expect(lender.getByTestId("balance")).toBeVisible();
  await lender.screenshot(shot("01-lender-dashboard"));

  await lender.getByTestId("new-agreement").click();
  await lender.getByTestId("amount").pressSequentially("30");
  await lender.waitForTimeout(500);
  await lender.screenshot(shot("02-amount"));
  await lender.getByTestId("next-1").click();
  await lender.getByRole("button", { name: "+10%" }).click();
  await lender.getByTestId("count").fill("2");
  await lender.getByTestId("interval-60").click();
  await lender.waitForTimeout(500);
  await lender.screenshot(shot("02-payback"));
  await lender.getByTestId("next-2").click();
  await lender.getByTestId("next-3").click(); // no deposit, guarantor or late fee this time
  await lender.getByTestId("note").fill("Playwright e2e");
  await expect(lender.getByTestId("summary")).toContainText("$33.00");
  await lender.waitForTimeout(500);
  await lender.screenshot(shot("02-review"));
  await lender.getByTestId("create").click();
  await lender.waitForTimeout(1200);
  await lender.screenshot(shot("02-working"));

  await lender.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await lender.getByTestId("claim-link").getAttribute("data-url"))!;
  expect(link).toMatch(/#k=[0-9a-f]{64}(&t=[\w-]{16})?$/);
  await lender.waitForTimeout(800);
  await lender.screenshot(shot("03-share-link"));
  console.log("agreement", link.replace(/#k=.*/, ""));

  // ---------- borrower, in a separate browser profile
  const borrowerCtx = await browser.newContext();
  const borrower = await borrowerCtx.newPage();
  await borrower.goto(link);
  await expect(borrower.getByTestId("headline")).toContainText("$30.00");
  await expect(borrower.getByTestId("terms")).toContainText("$33.00");
  await borrower.waitForTimeout(800);
  await borrower.screenshot(shot("04-borrower-invite"));
  await borrower.getByTestId("get-started").click();
  await privyEmailLogin(borrower, BORROWER.email, BORROWER.otp);
  await expect(borrower.getByTestId("accept")).toBeVisible({ timeout: 60_000 });
  await borrower.screenshot(shot("05-borrower-accept"));
  await borrower.getByTestId("accept").click();

  await expect(borrower.getByTestId("next-amount")).toHaveText("$16.50", { timeout: 120_000 });
  await borrower.screenshot(shot("06-active"));

  // ---------- installments are collected automatically, one per minute
  await expect(lender.getByTestId("installment-0")).toHaveAttribute("data-state", "paid", { timeout: 150_000 });
  await lender.screenshot(shot("07-first-paid"));
  await expect(lender.getByText("Fully repaid").first()).toBeVisible({ timeout: 150_000 });
  await expect(lender.getByTestId("progress")).toContainText("$33.00 of $33.00");
  await lender.screenshot(shot("08-repaid"));

  await lender.goto("/");
  await expect(lender.getByText("Fully repaid").first()).toBeVisible();
  await borrower.goto("/");
  await expect(borrower.getByText("Fully repaid").first()).toBeVisible();
  await borrower.screenshot(shot("09-borrower-home"));
});

test("a guest can start instantly and gets test money", async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  await page.goto("/");
  await page.getByTestId("onboarding-skip").click();
  await page.getByTestId("try-guest").click();
  await waitForFunds(page);
  await expect(page.getByTestId("balance")).toHaveText("$1,000.00");
  await page.screenshot(shot("10-guest"));
  await page.goto("/me");
  await expect(page.getByTestId("add-test-money")).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot(shot("11-me"));
});

test("ask for money, a friend funds it, and it pays back on its own", async ({ browser }) => {
  // ---------- borrower asks, as a guest
  const borrower = await (await browser.newContext(PHONE)).newPage();
  await borrower.goto("/");
  await borrower.getByTestId("onboarding-skip").click();
  await borrower.getByTestId("try-guest").click();
  await waitForFunds(borrower);
  await borrower.getByTestId("go-ask").click();
  await borrower.getByTestId("amount").pressSequentially("40");
  await borrower.waitForTimeout(500);
  await borrower.screenshot(shot("20-ask-amount"));
  await borrower.getByTestId("next-1").click();
  await borrower.getByRole("button", { name: "+5%" }).click();
  await borrower.getByTestId("count").fill("2");
  await borrower.getByTestId("interval-60").click();
  await borrower.getByTestId("next-2").click();
  await borrower.getByTestId("next-3").click();
  await borrower.getByTestId("note").fill("New laptop");
  await expect(borrower.getByTestId("summary")).toContainText("$42.00");
  await borrower.waitForTimeout(500);
  await borrower.screenshot(shot("21-ask-review"));
  await borrower.getByTestId("create").click();
  await borrower.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await borrower.getByTestId("claim-link").getAttribute("data-url"))!;
  await borrower.waitForTimeout(800);
  await borrower.screenshot(shot("22-ask-share"));

  // ---------- friend opens the link and sends the money
  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  await expect(friend.getByTestId("headline")).toContainText("$40.00");
  await expect(friend.getByTestId("terms")).toContainText("$42.00");
  await friend.waitForTimeout(800);
  await friend.screenshot(shot("23-fund-invite"));
  await friend.getByTestId("get-started").click();
  await privyEmailLogin(friend, LENDER.email, LENDER.otp);
  await friend.getByTestId("fund").click({ timeout: 60_000 });
  await expect(friend.getByTestId("next-amount")).toHaveText("$21.00", { timeout: 120_000 });

  // ---------- borrower has the money, and it comes back
  await expect(borrower.getByTestId("next-amount")).toHaveText("$21.00");
  await expect(friend.getByRole("heading", { name: "Fully repaid" })).toBeVisible({ timeout: 240_000 });
  await borrower.goto("/");
  await expect(borrower.getByTestId("balance")).toHaveText("$998.00");
  await borrower.screenshot(shot("24-ask-home"));
});

test("move money out to another wallet", async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  await page.goto("/");
  await page.getByTestId("onboarding-skip").click();
  await page.getByTestId("try-guest").click();
  await waitForFunds(page);
  await page.getByTestId("go-out").click();
  await page.getByTestId("amount").pressSequentially("1000.01");
  await expect(page.getByTestId("next-1")).toBeDisabled();
  await page.getByTestId("amount").fill("");
  await page.getByTestId("amount").pressSequentially("25.50");
  await page.waitForTimeout(500);
  await page.screenshot(shot("30-out-amount"));
  await page.getByTestId("next-1").click();

  await page.getByTestId("own-wallet").click();
  await expect(page.getByText("MetaMask").first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot(shot("31-out-own-wallet"));
  await page.keyboard.press("Escape");

  await page.getByTestId("to").fill("0x1234");
  await expect(page.getByTestId("send-out")).toBeDisabled();
  await page.getByTestId("to").fill("0xA39982588519c3C6E36446B817a193d6b7FC2C0A");
  await page.waitForTimeout(500);
  await page.screenshot(shot("32-out-to"));
  await page.getByTestId("send-out").click();
  await expect(page.getByTestId("sent")).toContainText("$25.50", { timeout: 60_000 });
  await page.waitForTimeout(2500);
  await page.screenshot(shot("33-out-sent"));
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page.getByTestId("balance")).toHaveText("$974.50");
});
