import { expect, type Page } from "@playwright/test";

/** Log in through the Privy modal with a Privy test account (fixed email + OTP). */
export async function privyEmailLogin(page: Page, email: string, otp: string) {
  const emailInput = page.locator('input[type="email"], input[placeholder*="email" i]').first();
  await emailInput.waitFor({ timeout: 30_000 });
  await emailInput.fill(email);
  await page.getByRole("button", { name: /submit/i }).click();
  const firstDigit = page.locator('input[name="code-0"], input[autocomplete="one-time-code"]').first();
  await firstDigit.waitFor({ timeout: 30_000 });
  await firstDigit.click();
  await page.keyboard.type(otp, { delay: 60 });
}

export async function waitForFunds(page: Page) {
  await expect(page.getByTestId("header-balance")).not.toHaveText(/^\$0\.00$|…/, { timeout: 90_000 });
}
