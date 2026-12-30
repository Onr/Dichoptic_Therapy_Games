// PLAYWRIGHT=/path/to/node_modules/playwright node scripts/garden-accessibility.js
// Use the installed Chromium. Fulfill loopback requests from the checkout without a server.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
/* global window, document, GardenPrototype, getComputedStyle, Image, WebGLRenderingContext */

const origin = 'http://127.0.0.1';
const errors = [];
const state = page => page.evaluate(() => GardenPrototype.getState());
const active = page => page.evaluate(() => document.activeElement.id);

async function openGame(browser, options = {}, init) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, ...options });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(index\.html|panoramas\/(space|landscape|aurora)-(4096|screen)\.webp)$/.test(url.pathname)) {
      errors.push(url.href);
      return route.abort();
    }
    return route.fulfill({ path: path.join(__dirname, '../test/garden', url.pathname) });
  });
  if (init) await page.addInitScript(init);
  await page.goto(origin + '/index.html');
  await page.waitForFunction(() => !!window.GardenPrototype);
  return page;
}

async function keyboard(browser) {
  const page = await openGame(browser);
  const press = key => page.keyboard.press(key);
  await press('Tab');
  assert.equal(await active(page), 'start');
  await press('Enter');
  assert.equal(await active(page), 'board');
  assert.ok(await page.locator('#board:focus-visible').isVisible());
  await press('ArrowRight');
  assert.equal((await state(page)).focus, 1);
  assert.match(await page.locator('#accessible').textContent(), /Selected tile 2:/);
  await press('Enter');
  assert.equal((await state(page)).attempts, 1);

  await page.locator('#pause').press('Enter');
  assert.equal((await state(page)).paused, true);
  assert.equal(await active(page), 'pause');
  await press('Enter');
  assert.equal(await active(page), 'board');
  assert.equal((await state(page)).paused, false);
  await press('ArrowDown');
  assert.equal((await state(page)).focus, 4);
  await press('Enter');
  assert.equal((await state(page)).attempts, 2);

  // Read the random challenge, but play the whole stage through keys.
  for (let i = 0; i < 5; i++) {
    const { challenge, focus, stageSummary } = await state(page);
    if (stageSummary) break;
    const index = challenge.tiles.findIndex(t =>
      t.shape === challenge.target.shape && t.stripes === challenge.target.stripes);
    for (let n = (index - focus + 9) % 9; n > 0; n--) await press('ArrowRight');
    await press('Space');
  }
  assert.equal((await state(page)).stageSummary.matches, 5);
  await press('Tab');
  assert.equal(await active(page), 'saveHistory');
  await page.waitForFunction(() => GardenPrototype.getState().stage === 2);
  assert.equal(await active(page), 'saveHistory');
  await press('Shift+Tab');
  await press('Escape');
  assert.equal((await state(page)).running, false);

  await page.locator('#playSettings summary').click();
  await page.locator('#mode').selectOption('rg');
  await page.locator('#start').press('Space');
  assert.equal(await active(page), 'start');
  assert.equal((await state(page)).running, false);
  await page.locator('#confirm').check();
  await page.locator('#start').press('Space');
  assert.equal(await active(page), 'board');
  assert.equal((await state(page)).mode, 'rg');
  assert.doesNotMatch(await page.locator('#accessible').textContent(), /Target|Selected tile/);
  await page.close();
  console.log('PASS keyboard Start, arrows, Enter, Resume, Space, auto-advance, Escape and glasses check');
}

// Sample the rendered background across the text area with only the glyphs hidden.
async function contrast(guide) {
  const png = await guide.screenshot({ style: '.game-guide { color: transparent !important }' });
  return guide.evaluate(async (el, data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const inset = parseInt(getComputedStyle(el).paddingLeft, 10);
    const pixels = ctx.getImageData(inset, 1, image.width - 2 * inset, image.height - 2).data;
    const linear = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    const luminance = (r, g, b) => 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
    const fg = luminance(...getComputedStyle(el).color.match(/\d+/g));
    let min = Infinity;
    for (let i = 0; i < pixels.length; i += 4) {
      const bg = luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
      min = Math.min(min, (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05));
    }
    return min;
  }, png.toString('base64'));
}

async function touchAndLayout(browser, width) {
  const page = await openGame(browser, { viewport: { width, height: 844 }, hasTouch: true, isMobile: width <= 500 });
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  await fits();
  const board = page.locator('#board');
  // A browser can naturally focus the tapped canvas. Watch for scripted focus separately.
  await board.evaluate(el => {
    const focus = el.focus.bind(el);
    window.focusCalls = 0;
    el.focus = (...args) => { window.focusCalls++; focus(...args); };
  });
  for (const [id, paused] of [['start', false], ['pause', true], ['pause', false]]) {
    await page.locator('#' + id).tap();
    assert.equal((await state(page)).paused, paused);
    assert.notEqual(await active(page), 'board');
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  }
  const summary = page.locator('#playSettings summary');
  await summary.tap();
  await page.locator('#backdrop').selectOption('space');
  await page.waitForSelector('#gardenBoard[data-photo-ready="true"]');
  await fits();
  await summary.tap();
  await fits();
  const point = await board.evaluate(el => {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect(), t = GardenPrototype.tileRect(7);
    return { x: r.left + (t.x + t.w / 2) * r.width / el.width,
      y: r.top + (t.y + t.h / 2) * r.height / el.height, scroll: window.scrollY };
  });
  await page.touchscreen.tap(point.x, point.y);
  assert.equal((await state(page)).focus, 7);
  assert.equal((await state(page)).attempts, 1);
  assert.equal(await page.evaluate(() => window.focusCalls), 0);
  assert.equal(await page.evaluate(() => window.scrollY), point.scroll);
  await page.locator('#gardenBoard').evaluate(async el => {
    const photo = new Image();
    photo.src = getComputedStyle(el).backgroundImage.split('"')[1];
    await photo.decode();
    if (!photo.src.includes('space-screen.webp')) throw Error('Missing Space photo');
  });
  const ratio = await contrast(page.locator('.game-guide'));
  assert.ok(ratio >= 4.5 && Number.isFinite(ratio), `Space contrast at ${width}px: ${ratio}`);
  console.log(`PASS ${width}px touch, no overflow or focus jump, Space minimum ${ratio.toFixed(4)}:1`);
  await page.close();
}

// Keep the game's WebGL setup and click handler. No headset frames are produced.
function mockXR() {
  window.requests = [];
  window.XRWebGLLayer = class {};
  WebGLRenderingContext.prototype.makeXRCompatible = async () => {};
  Object.defineProperty(window.navigator, 'xr', { value: {
    isSessionSupported: type => new Promise((resolve, reject) => {
      if (type === 'immersive-vr') {
        window.resolveVR = resolve;
        window.rejectVR = reject;
      } else window.resolveAR = resolve;
    }),
    requestSession: type => new Promise((resolve, reject) => {
      window.requests.push([type, window.event?.isTrusted, window.navigator.userActivation.isActive]);
      window.deny = () => reject(new window.DOMException('Denied', 'NotAllowedError'));
      window.accept = () => resolve(Object.assign(new window.EventTarget(), {
        environmentBlendMode: type === 'immersive-ar' ? 'alpha-blend' : 'opaque',
        updateRenderState() {},
        requestReferenceSpace: async () => new window.EventTarget(),
        requestAnimationFrame() {},
        async end() { this.dispatchEvent(new window.Event('end')); }
      }));
    })
  } });
}

async function xrLifecycle(browser) {
  const absent = await openGame(browser, {}, () => Object.defineProperty(window.navigator, 'xr', { value: undefined }));
  assert.ok(await absent.locator('#xr').isDisabled());
  assert.match(await absent.locator('#xrAvailability').innerText(), /does not expose WebXR/);
  await absent.close();

  const page = await openGame(browser, {}, mockXR);
  const button = page.locator('#xr'), status = page.locator('#xrAvailability');
  const request = async type => {
    await button.click();
    assert.deepEqual(await page.evaluate(() => window.requests.at(-1)), [type, true, true]);
    assert.ok(await button.isDisabled());
    assert.ok(await page.locator('#backdrop').isDisabled());
  };
  const acceptAndStop = async () => {
    await page.evaluate(() => window.accept());
    await page.waitForFunction(() => GardenPrototype.getState().xrActive);
    assert.ok(await button.isDisabled());
    assert.ok(await page.locator('#start').isDisabled());
    await page.locator('#end').click();
    await page.waitForFunction(() => !GardenPrototype.getState().xrActive);
    assert.ok(await button.isEnabled());
    assert.ok(await page.locator('#start').isEnabled());
    assert.ok(await page.locator('#backdrop').isEnabled());
  };

  assert.match(await status.innerText(), /Checking immersive VR/);
  assert.ok(await button.isEnabled());
  await page.evaluate(() => window.resolveVR(false));
  assert.ok(await button.isDisabled());
  assert.ok(await button.evaluate(el => el.disabled && getComputedStyle(el).opacity < 1));
  assert.match(await status.innerText(), /unavailable.*Start/);
  assert.equal(await button.getAttribute('aria-describedby'), 'xrAvailability');
  await page.locator('#playSettings summary').click();
  await page.locator('#backdrop').selectOption('passthrough');
  assert.match(await status.innerText(), /Checking immersive AR/);
  await page.evaluate(() => window.resolveAR(true));
  await request('immersive-ar');
  await acceptAndStop();
  await page.locator('#backdrop').selectOption('black');
  assert.ok(await button.isDisabled());

  await page.reload();
  await request('immersive-vr'); // Direct gesture while the probe is pending.
  await page.locator('#start').press('Enter');
  assert.equal(await active(page), 'start');
  assert.equal((await state(page)).running, false);
  await page.evaluate(() => { window.resolveVR(true); window.resolveAR(false); });
  assert.ok(await button.isDisabled());
  await page.evaluate(() => window.deny());
  assert.match(await status.innerText(), /permission was not granted/);
  assert.ok(await button.isEnabled());
  await request('immersive-vr');
  await acceptAndStop();
  assert.equal(await page.evaluate(() => window.requests.length), 2);

  await page.reload();
  await page.evaluate(() => window.rejectVR(new Error('Probe failed')));
  assert.ok(await button.isEnabled());
  assert.match(await status.innerText(), /unknown/);
  await request('immersive-vr');
  await acceptAndStop();
  await page.reload();
  await page.evaluate(() => window.resolveVR(undefined));
  assert.ok(await button.isEnabled());
  assert.match(await status.innerText(), /unknown/);
  await page.close();
  console.log('PASS mocked XR unavailable, pending, AR vs VR, trusted requests, denial, retry, end and failed probe');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    console.log('Chromium', browser.version());
    await keyboard(browser);
    for (const width of [320, 390, 500, 1366]) await touchAndLayout(browser, width);
    await xrLifecycle(browser);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
