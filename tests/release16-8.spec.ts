import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseAnnouncementSchedule } from '../src/utils/office-announcement.mjs';

test('private Open Dental readiness page stays noindex, local, and out of patient navigation', async ({ page }) => {
  await page.goto('/review/open-dental/');

  await expect(page.getByRole('heading', { name: 'Use Open Dental first—without duplicating the practice system.' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i);
  await expect(page.locator('.modern-mobile-dock')).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByText('No patient-system link is active yet.')).toBeVisible();

  const patientNav = page.locator('.modern-nav');
  await expect(patientNav.getByRole('link', { name: /Open Dental/i })).toHaveCount(0);
});

test('Open Dental references open directly and safely', async ({ page }) => {
  await page.goto('/review/open-dental/');

  const webForms = page.getByRole('link', { name: 'Web Forms feature' });
  await expect(webForms).toHaveAttribute('href', 'https://www.opendental.com/site/webforms.html');
  await expect(webForms).toHaveAttribute('target', '_blank');
  await expect(webForms).toHaveAttribute('rel', /noopener/);

  const apiSetup = page.getByRole('link', { name: 'API setup and third-party access' });
  await expect(apiSetup).toHaveAttribute('href', 'https://www.opendental.com/manual/fhir.html');
  await expect(apiSetup).toHaveAttribute('target', '_blank');
  await expect(apiSetup).toHaveAttribute('rel', /noopener/);
});

test('Open Dental readiness mobile review screenshot', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/review/open-dental/');
  await expect(page.getByRole('heading', { name: 'Use Open Dental first—without duplicating the practice system.' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('release16-8-open-dental-mobile.png'), fullPage: true });
});

test('the published announcement matches the CMS setting on each route without duplication', async ({ page }) => {
  const { announcement } = JSON.parse(await readFile(new URL('../src/data/site.json', import.meta.url), 'utf8'));
  expect(typeof announcement.enabled).toBe('boolean');
  if (announcement.enabled) {
    const { startsAt, endsAt } = parseAnnouncementSchedule(announcement);
    const activeTime = startsAt ?? (endsAt === null ? Date.UTC(2027, 0, 4, 12) : endsAt - 60_000);
    await page.clock.setFixedTime(new Date(activeTime));
  }

  for (const path of ['/', '/about/', '/modern/', '/modern/about/']) {
    await page.goto(path);
    const banners = page.locator('.office-announcement');
    if (!announcement.enabled) {
      await expect(banners).toHaveCount(0);
      continue;
    }
    await expect(banners).toHaveCount(1);
    const banner = page.getByRole('complementary', { name: 'Office announcement' });
    await expect(banner).toBeVisible();
    await expect(banner.locator('[data-announcement-text]')).toHaveText(announcement.text.trim());
  }

  if (announcement.enabled) {
    await page.getByRole('button', { name: 'Dismiss office announcement' }).press('Enter');
    await expect(page.locator('main')).toBeFocused();
    await page.goto('/');
    await expect(page.locator('.office-announcement')).toHaveCount(1);
    await expect(page.locator('.office-announcement')).toBeHidden();
  }
});

async function readAnnouncementRuntime(page: Page) {
  const scripts = (await page.locator('script:not([src])').allTextContents())
    .filter((source) => source.includes('dfd-office-announcement-dismissed'));
  if (scripts.length !== 1) {
    throw new Error('Expected exactly one emitted office announcement script; found ' + scripts.length);
  }
  return scripts[0];
}

test('announcement fixture runtime refuses missing or ambiguous emitted scripts', async ({ page }) => {
  await page.setContent('<main>Local fixture without the announcement script</main>');
  await expect(readAnnouncementRuntime(page)).rejects.toThrow('found 0');

  const marker = '<script>/* dfd-office-announcement-dismissed */</script>';
  await page.setContent('<main>Local fixture with duplicate script markers</main>' + marker + marker);
  await expect(readAnnouncementRuntime(page)).rejects.toThrow('found 2');
});

test('built announcement runtime handles fixed OFF, start, dismissal and expiry fixtures', async ({ page }) => {
  // Run the exact emitted script, not a second implementation. Fixtures are local,
  // so the OFF and scheduled tests also run when the practice's real copy is enabled.
  const built = await page.goto('/');
  expect(built?.ok()).toBeTruthy();
  const runtime = await readAnnouncementRuntime(page);
  const hash = createHash('sha256').update(runtime).digest('base64');
  const start = Date.UTC(2027, 0, 4, 13);
  const end = start + 60_000;
  const fixture = Object.freeze({ off: '', first: 'Fictional timed notice', second: 'Updated fictional timed notice' });
  await page.route(/\/__office-announcement-fixture\/(off|first|second)\/$/, async (route) => {
    const type = new URL(route.request().url()).pathname.split('/')[2] as keyof typeof fixture;
    const markup = fixture[type] ? [
      '<aside class="office-announcement" aria-label="Office announcement" hidden data-announcement-start="' + start +
      '" data-announcement-end="' + end + '">',
      '<span data-announcement-text>' + fixture[type] + '</span>',
      '<button type="button" class="office-announcement__dismiss" hidden>Dismiss office announcement</button></aside>'
    ].join('') : '';
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      headers: { 'content-security-policy': "default-src 'none'; script-src 'sha256-" + hash + "'" },
      body: '<!doctype html><html lang="en"><title>Local fixture</title><body>' + markup +
        '<main>Unobstructed site content</main><script type="module">' + runtime + '</script></body></html>'
    });
  });

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(start - 60_000) });
  await page.clock.pauseAt(new Date(start - 5_000));
  await page.goto('/__office-announcement-fixture/off/');
  await expect(page.locator('.office-announcement')).toHaveCount(0);
  await expect(page.locator('main')).toBeVisible();
  await page.goto('/__office-announcement-fixture/first/');
  const banner = page.locator('.office-announcement');
  await expect(banner).toHaveCount(1);
  await expect(banner).toBeHidden();
  await page.clock.fastForward(5_001);
  await expect(banner).toBeVisible();
  await expect(banner.locator('[data-announcement-text]')).toHaveText(fixture.first);
  await banner.getByRole('button', { name: 'Dismiss office announcement' }).press('Enter');
  await expect(banner).toBeHidden();
  await expect(page.locator('main')).toBeFocused();
  await page.reload();
  await expect(banner).toBeHidden();
  await page.goto('/__office-announcement-fixture/second/');
  await expect(banner).toBeVisible();
  await expect(banner.locator('[data-announcement-text]')).toHaveText(fixture.second);
  await page.clock.fastForward(end - start);
  await expect(banner).toBeHidden();
  expect(errors).toEqual([]);
});

test('Release 16.8 pages reflow and have no serious or critical axe findings', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });

  for (const path of ['/review/open-dental/', '/modern/', '/']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? ''))).toEqual([]);
  }
});
