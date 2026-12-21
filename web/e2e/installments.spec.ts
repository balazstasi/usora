import { expect, test } from "@playwright/test";
import { onboard, privyEmailLogin, waitForFunds } from "./helpers";

const LENDER = { email: process.env.LENDER_EMAIL!, otp: process.env.LENDER_OTP! };
const BORROWER = { email: process.env.BORROWER_EMAIL!, otp: process.env.BORROWER_OTP! };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
const shot = (name: string) => ({ path: `e2e/.results/${name}.png` });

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
  await lender.getByTestId("note").fill("Playwright e2e");
  await expect(lender.getByTestId("summary")).toContainText("$33.00");
  await lender.waitForTimeout(500);
  await lender.screenshot(shot("02-review"));
  await lender.getByTestId("create").click();
  await lender.waitForTimeout(1200);
  await lender.screenshot(shot("02-working"));

  await lender.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await lender.getByTestId("claim-link").getAttribute("data-url"))!;
  expect(link).toMatch(/#k=[0-9a-f]{64}$/);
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
