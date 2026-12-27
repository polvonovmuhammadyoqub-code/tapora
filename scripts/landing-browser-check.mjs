import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const frameSelector = '.tapora-tour-frame';
const samples = [.035, .27, .48, .71, .93];
const sizes = [
  [1280, 720], [1366, 768], [1440, 900], [1920, 1080],
  [768, 1024], [1024, 768], [360, 800], [375, 812], [390, 844], [430, 932],
];
const nameOf = (browser) => browser.browserType().name();

async function jumpToTour(page, progress) {
  await page.evaluate(({ frameSelector, progress }) => {
    const frame = document.querySelector(frameSelector);
    const track = frame.parentElement;
    const inset = Number.parseFloat(getComputedStyle(frame).top);
    const start = track.getBoundingClientRect().top + scrollY - inset;
    scrollTo({ top: start + (track.offsetHeight - frame.offsetHeight) * progress, behavior: 'instant' });
  }, { frameSelector, progress });
}

async function expectStage(page, index) {
  try {
    await page.waitForFunction(({ selector, index }) => {
      const frame = document.querySelector(selector);
      const step = frame?.querySelectorAll('.tapora-tour-step')[index - 1];
      return frame?.dataset.stage === String(index) && step && Number(getComputedStyle(step).opacity) > .92;
    }, { selector: frameSelector, index }, { timeout: 7000 });
  } catch (cause) {
    const status = await page.locator(frameSelector).evaluate((frame) => ({
      stage: frame.dataset.stage,
      y: frame.getBoundingClientRect().top,
      trackY: frame.parentElement.getBoundingClientRect().top,
      opacity: [...frame.querySelectorAll('.tapora-tour-step')].map((step) => getComputedStyle(step).opacity),
      width: innerWidth, height: innerHeight,
    }));
    throw new Error('Expected readable story stage ' + index + '. ' + JSON.stringify(status), { cause });
  }
}

async function readyImage(locator) {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate((img) => img.decode());
  assert.ok(await locator.evaluate((img) => img.naturalWidth > 0), 'Image must decode.');
}

export async function verifyPremiumLanding(browser, origin, outputDirectory = process.env.TAPORA_LANDING_QA_DIR) {
  const engine = nameOf(browser);
  const folder = outputDirectory ? resolve(outputDirectory, engine) : undefined;
  if (folder) await mkdir(folder, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.name));
  if (engine === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  else await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value) => { window.taporaCopied = value; } },
    });
  });
  const screenshot = async (name, locator = page) => {
    if (folder) await locator.screenshot({ path: resolve(folder, name + '.jpg'), quality: 86 });
  };
  const frame = page.locator(frameSelector);
  try {
    await page.goto(origin);
    await page.getByRole('navigation', { name: 'Tapora haqida' }).waitFor();
    const heroTitle = await page.locator('h1').textContent();
    assert.ok(heroTitle?.startsWith('Bir teginish.'));
    for (const route of ['cashier','merchant','admin','agent']) {
      assert.equal(await page.getByRole('navigation', { name: 'Tapora Workspaces' }).locator('a[href="/' + route + '/"]').count(), 1);
    }
    await screenshot('01-landing-desktop');
    await readyImage(page.locator('#problem img'));
    await screenshot('02-problem-photo', page.locator('#problem'));
    await page.getByRole('link', { name: 'Qanday ishlaydi', exact: true }).click();
    await page.waitForURL('**/#how-it-works');
    await page.waitForFunction(() => Math.abs(document.querySelector('#how-it-works').getBoundingClientRect().top - 16) < 3);
    await frame.waitFor();
    assert.equal(await frame.evaluate((el) => getComputedStyle(el).position), 'sticky');
    const desktopInset = await frame.evaluate((el) => Number.parseFloat(getComputedStyle(el).top));
    for (const [i, progress] of samples.entries()) {
      await jumpToTour(page, progress);
      await expectStage(page, i + 1);
      assert.ok(Math.abs((await frame.boundingBox()).y - desktopInset) <= 2, 'Story must remain pinned.');
      if (i === 0) {
        await frame.locator('.tapora-tour-tile').evaluate((img) => img.decode());
      } else {
        assert.ok(await frame.locator('.tapora-tour-phone').evaluate((el) => +getComputedStyle(el).opacity > .7));
        const screen = frame.locator('.tapora-tour-screen-layer[data-tour-step="' + i + '"]');
        assert.ok(await screen.evaluate((el) => Number(getComputedStyle(el).opacity) > .92),
          'The matching phone screen must be readable at story stage ' + (i + 1));
      }
      await screenshot('03-story-stage-' + (i + 1));
    }
    await frame.locator('.tapora-tour-telegram').getByText('@Tapreceipt_bot').waitFor();
    await jumpToTour(page, 1.29);
    assert.ok((await frame.boundingBox()).y < -60, 'Story must release after the last stage.');
    for (let i = samples.length - 1; i >= 0; i--) {
      await jumpToTour(page, samples[i]);
      await expectStage(page, i + 1);
    }
    await jumpToTour(page, .48);
    await expectStage(page, 3);
    await page.reload();
    await frame.waitFor();
    await jumpToTour(page, .48);
    await expectStage(page, 3);
    await jumpToTour(page, .035);
    await expectStage(page, 1);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 460);
    await page.waitForFunction(() => Number(document.querySelector('.tapora-tour-frame')?.dataset.stage) > 1);

    await page.getByRole('button', { name: 'EN', exact: true }).first().click();
    await page.getByRole('heading', { name: 'How Tapora works', exact: true }).waitFor();
    const pricing = page.locator('#pricing');
    await page.getByRole('link', { name: 'Device', exact: true }).click();
    await page.waitForURL('**/#pricing');
    await pricing.scrollIntoViewIfNeeded();
    const product = pricing.locator('figure img');
    await readyImage(product);
    assert.match(await product.getAttribute('alt'), /White/);
    await screenshot('04-product-white', pricing);
    await pricing.getByRole('button', { name: 'Black', exact: true }).click();
    await readyImage(product);
    assert.match(await product.getAttribute('alt'), /Black/);
    await screenshot('05-product-black', pricing);
    for (const view of ['Front view','Top view','Close-up','At the checkout','Three-quarter view']) {
      const selector = pricing.getByRole('button', { name: view, exact: true });
      await selector.focus();
      await page.keyboard.press('Enter');
      await readyImage(product);
      assert.equal(await selector.getAttribute('aria-pressed'), 'true');
      assert.ok((await product.getAttribute('alt')).endsWith(view));
    }
    const opener = pricing.getByRole('button', { name: 'Ask about pricing', exact: true });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Contact Tapora' });
    await dialog.waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate((element) => element.contains(document.activeElement)), true);
    assert.equal(await dialog.getByRole('link', { name: 'Call' }).getAttribute('href'), 'tel:+998921985099');
    await dialog.getByText('+998 92 198 50 99', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Copy number' }).click();
    await dialog.getByText('Phone number copied.', { exact: true }).waitFor();
    const copied = await page.evaluate(async (browserName) => browserName === 'chromium'
      ? navigator.clipboard.readText() : window.taporaCopied, engine);
    assert.equal(copied, '+998 92 198 50 99');
    await screenshot('06-business-contact');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate((element) => element === document.activeElement), true);
    await page.getByRole('link', { name: 'For business', exact: true }).click();
    await page.waitForURL('**/#business');
    await page.getByRole('heading', { name: 'A smarter solution for your business.' }).waitFor();
    await page.locator('#connect').getByRole('button', { name: 'Connect my store' }).click();
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await jumpToTour(page, .48);
      await expectStage(page, 3);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        'No horizontal overflow at ' + width + '×' + height);
      const phone = await frame.locator('.tapora-tour-phone').boundingBox();
      const copy = await frame.locator('.tapora-tour-step').nth(2).boundingBox();
      const overlap = Math.min(phone.x + phone.width, copy.x + copy.width) > Math.max(phone.x, copy.x) &&
        Math.min(phone.y + phone.height, copy.y + copy.height) > Math.max(phone.y, copy.y);
      assert.equal(overlap, false, 'Phone and copy must not overlap at ' + width + '×' + height);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await screenshot('07-landing-mobile');
    await page.getByRole('button', { name: 'RU', exact: true }).first().click();
    await page.getByRole('heading', { name: 'Как работает Tapora?', exact: true }).waitFor();
    await jumpToTour(page, .48);
    await expectStage(page, 3);
    await screenshot('08-story-mobile');
    await page.locator('#connect').getByRole('button', { name: 'Подключить магазин' }).click();
    const mobileDialog = page.getByRole('dialog', { name: 'Связаться с Tapora' });
    await mobileDialog.waitFor();
    assert.equal(await mobileDialog.getByRole('link', { name: 'Позвонить', exact: true }).getAttribute('href'), 'tel:+998921985099');
    await mobileDialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await mobileDialog.waitFor({ state: 'hidden' });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(origin + '/#how-it-works');
    await page.waitForFunction((selector) => {
      const frame = document.querySelector(selector);
      if (!frame || getComputedStyle(frame).position !== 'static') return false;
      const steps = [...frame.querySelectorAll('.tapora-tour-step')];
      return steps.length === 5 && steps.every((step) => Number(getComputedStyle(step).opacity) === 1);
    }, frameSelector);
    await screenshot('09-reduced-motion', page.locator('#how-it-works'));
    assert.deepEqual(pageErrors, []);
    console.log('PASS', engine, 'landing scroll forward and reverse, sticky release, 10 viewports, gallery, contact and reduced motion');
  } finally {
    await context.close();
  }

  if (folder && engine === 'chromium') {
    const recorded = await browser.newContext({
      viewport: { width: 1280, height: 720 }, colorScheme: 'light',
      recordVideo: { dir: folder, size: { width: 960, height: 540 } },
    });
    const tour = await recorded.newPage();
    const video = tour.video();
    try {
      await tour.goto(origin + '/#how-it-works');
      await tour.locator(frameSelector).waitFor();
      await jumpToTour(tour, 0);
      await tour.evaluate(async (selector) => {
        const frame = document.querySelector(selector);
        const track = frame.parentElement;
        const length = track.offsetHeight - frame.offsetHeight;
        const start = window.scrollY;
        const started = performance.now();
        await new Promise((resolve) => {
          function scroll(now) {
            const p = Math.min(1, (now - started) / 6600);
            window.scrollTo({ top: start + length * p * 1.12, behavior: 'instant' });
            if (p < 1) requestAnimationFrame(scroll);
            else resolve(null);
          }
          requestAnimationFrame(scroll);
        });
      }, frameSelector);
    } finally {
      await recorded.close();
      if (video) {
        const original = await video.path();
        const { rename } = await import('node:fs/promises');
        await rename(original, resolve(folder, 'scroll-story.webm'));
      }
    }
  }
}

// Standalone visual pass against built customer assets. Only the public config is stubbed.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { default: express } = await import('express');
  const app = express();
  app.get('/api/v1/config', (_req, res) => res.json({ supabaseUrl: origin, supabasePublishableKey: 'sb_publishable_visual' }));
  app.use(express.static(resolve('apps/customer/dist')));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://localhost:' + server.address().port;
  let browser;
  try {
    browser = process.env.TAPORA_E2E_WEBKIT === '1' ? await webkit.launch()
      : await chromium.launch({ executablePath: process.env.TAPORA_CHROMIUM_PATH });
    await verifyPremiumLanding(browser, origin);
  } finally {
    await browser?.close();
    server.close();
  }
}
