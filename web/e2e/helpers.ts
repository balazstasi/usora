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

/** Walk through the three onboarding slides to the welcome screen. */
export async function onboard(page: Page, shot?: (name: string) => { path: string }) {
  for (const title of ["Send money", "They say yes", "It comes back"]) {
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.waitForTimeout(600);
    if (shot) await page.screenshot(shot(`00-${title.replaceAll(" ", "-").toLowerCase()}`));
    await page.getByTestId("onboarding-next").click();
  }
  await expect(page.getByTestId("get-started")).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(600);
  if (shot) await page.screenshot(shot("00-welcome"));
}

export async function waitForFunds(page: Page) {
  await expect(page.getByTestId("balance")).not.toHaveText(/^\$0\.00$|…/, { timeout: 90_000 });
}
