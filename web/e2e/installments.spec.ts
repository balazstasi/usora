import { expect, test } from "@playwright/test";
import { privyEmailLogin, waitForFunds } from "./helpers";

const LENDER = { email: process.env.LENDER_EMAIL!, otp: process.env.LENDER_OTP! };
const BORROWER = { email: process.env.BORROWER_EMAIL!, otp: process.env.BORROWER_OTP! };
const shot = (name: string) => ({ path: `e2e/.results/${name}.png` });

test("send with a payback plan, accept via link, installments come back automatically", async ({ browser }) => {
  // ---------- lender
  const lenderCtx = await browser.newContext();
  const lender = await lenderCtx.newPage();
  await lender.goto("/");
  await lender.getByTestId("get-started").click();
  await privyEmailLogin(lender, LENDER.email, LENDER.otp);
  await waitForFunds(lender);
  await expect(lender.getByTestId("balance")).toBeVisible();
  await lender.screenshot(shot("01-lender-dashboard"));

  await lender.getByTestId("new-agreement").click();
  await lender.getByTestId("amount").fill("30");
  await lender.getByRole("button", { name: /\+10%/ }).click();
  await lender.getByTestId("count").fill("2");
  await lender.getByTestId("interval").selectOption("60");
  await lender.getByTestId("note").fill("Playwright e2e");
  await expect(lender.getByTestId("summary")).toContainText("$33.00");
  await lender.screenshot(shot("02-new-agreement"));
  await lender.getByTestId("create").click();

  await lender.waitForURL(/\/a\/\d+/, { timeout: 90_000 });
  const link = (await lender.getByTestId("claim-link").textContent())!.trim();
  expect(link).toMatch(/#k=[0-9a-f]{64}$/);
  await lender.screenshot(shot("03-share-link"));
  console.log("agreement", link.replace(/#k=.*/, ""));

  // ---------- borrower, in a separate browser profile
  const borrowerCtx = await browser.newContext();
  const borrower = await borrowerCtx.newPage();
  await borrower.goto(link);
  await expect(borrower.getByText(/Someone is sending you \$30\.00/)).toBeVisible();
  await borrower.screenshot(shot("04-borrower-invite"));
  await borrower.getByTestId("accept-signin").click();
  await privyEmailLogin(borrower, BORROWER.email, BORROWER.otp);
  await expect(borrower.getByTestId("accept")).toBeVisible({ timeout: 60_000 });
  await borrower.getByTestId("agree").check();
  await borrower.screenshot(shot("05-borrower-accept"));
  await borrower.getByTestId("accept").click();

  await expect(borrower.getByTestId("next-amount")).toHaveText("$16.50", { timeout: 120_000 });
  await borrower.screenshot(shot("06-active"));

  // ---------- installments are collected automatically, one per minute
  await expect(lender.getByTestId("installment-0")).toHaveAttribute("data-state", "paid", { timeout: 150_000 });
  await lender.screenshot(shot("07-first-paid"));
  await expect(lender.getByText("Fully repaid").first()).toBeVisible({ timeout: 150_000 });
  await expect(lender.getByTestId("progress")).toContainText("$33.00 of $33.00");
  await lender.screenshot({ ...shot("08-repaid"), fullPage: true });

  await lender.goto("/");
  await expect(lender.getByText("Fully repaid").first()).toBeVisible();
  await borrower.goto("/");
  await expect(borrower.getByText("Fully repaid").first()).toBeVisible();
  await borrower.screenshot({ ...shot("09-borrower-dashboard"), fullPage: true });
});

test("a guest can start instantly and gets test money", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByTestId("try-guest").click();
  await waitForFunds(page);
  await expect(page.getByTestId("balance")).toHaveText("$1,000.00");
  await page.screenshot(shot("10-guest"));
});
