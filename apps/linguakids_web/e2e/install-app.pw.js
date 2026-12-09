import {expect, test} from '@playwright/test';

test('opens the install action and handles the platform’s install flow', async ({page, isMobile}, info) => {
  const ios = info.project.name === 'ios';
  await page.route('**/config.json', route => route.fulfill({json:{PREVIEW:true}}));
  if (!ios) await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const request = new Event('beforeinstallprompt', {cancelable:true});
      request.prompt = async () => { window.installPromptOpened = true; };
      request.userChoice = Promise.resolve({outcome:'accepted'});
      window.dispatchEvent(request);
    });
  });
  await page.goto('/#/login');
  const install = page.getByRole('dialog', {name:'Install LinguaKids'});
  if (isMobile) {
    await expect(install).toBeVisible();
    await expect.poll(() => install.evaluate(node => Math.abs(node.getBoundingClientRect().bottom - innerHeight))).toBeLessThan(2);
  } else {
    await expect(install).toHaveCount(0);
    await page.getByRole('button', {name:'Install app', exact:true}).click();
  }
  if (ios) {
    await expect(install.getByText('Add to Home Screen', {exact:true})).toBeVisible();
    await install.getByRole('button', {name:'Not now'}).click();
    await expect(install).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', {name:'Install app', exact:true})).toBeVisible();
    await expect(install).toHaveCount(0);
  } else {
    if (isMobile) await install.getByRole('button',{name:'Install app',exact:true}).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.installPromptOpened))).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByRole('button',{name:'Install app',exact:true})).toHaveCount(0);
  }
});
