import { test as base, expect } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';

// Give each local test its own visitor IP so independent auth flows do not
// consume one another's rate limit. Cloudflare supplies this header in production.
export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    if (process.env.ATLAS_TEST_URL) return use(extraHTTPHeaders);
    const bytes = createHash('sha256')
      .update(testInfo.testId + randomUUID())
      .digest();
    await use({ ...extraHTTPHeaders, 'cf-connecting-ip': `198.18.${bytes[0]}.${bytes[1]}` });
  },
});
export { expect };
