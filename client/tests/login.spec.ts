import { expect, test } from '@playwright/test';

test('login page renders SR branding and password manager friendly inputs', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText('Sign in to your account')).toBeVisible();
  await expect(page.locator('input[autocomplete="username"]')).toBeVisible();
  await expect(page.locator('input[autocomplete="current-password"]')).toBeVisible();
});
