import {test as base} from '@playwright/test';

// The install sheet has its own browser tests. Workspace scenarios use a browser
// that has already seen the prompt.
export const test = base.extend({
  page: async ({page}, use) => {
    await page.addInitScript(() => localStorage.setItem('linguakids.install-reminder-seen', '1'));
    await use(page);
  },
});
