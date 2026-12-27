import { expect, type Locator } from '@playwright/test';

// Exercise the visible shadcn menu, including its portal and focus restoration.
export async function selectOption(trigger: Locator, value: string) {
  const page = trigger.page();
  await trigger.click();
  await page
    .getByRole('option')
    .and(page.locator(`[data-value=${JSON.stringify(value)}]`))
    .click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}
