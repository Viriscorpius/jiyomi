import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import { chromium, webkit, expect } from "@playwright/test";
import { excelFixture } from "./spreadsheet-fixture.mjs";

let browser, server, base, workerOverride;
const prefix = "/yomi-reader/";
const engineName = process.env.PWA_BROWSER_ENGINE || "chromium";
const mime = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
before(async () => {
  server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const matchedPrefix = [prefix, "/jiyomi/"].find((value) => path.startsWith(value));
    if (!matchedPrefix || path.includes("..")) { res.writeHead(404).end(); return; }
    const file = path.slice(matchedPrefix.length) || "index.html";
    try {
      const bytes = file === "sw.js" && workerOverride ? workerOverride : await readFile(join(process.cwd(), "dist", file));
      res.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream" }).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}${prefix}`;
  browser = process.env.PWA_BROWSER_ENGINE === "webkit"
    ? await webkit.launch({ headless: true })
    : await chromium.launch({ channel: process.env.PWA_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined), headless: true });
  await mkdir("test-results", { recursive: true });
});
after(async () => {
  await browser?.close();
  await new Promise((resolve) => server ? server.close(resolve) : resolve());
});

async function noOverflow(page, label) {
  const size = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  if (size.content > size.viewport + 1) {
    console.log(label, await page.evaluate(() => [...document.querySelectorAll("body *")]
      .map((element) => ({ tag: element.tagName, class: element.className?.baseVal ?? element.className, right: Math.round(element.getBoundingClientRect().right), width: Math.round(element.getBoundingClientRect().width) }))
      .filter((element) => element.right > innerWidth + 1).slice(0, 15)));
    await page.screenshot({ path: `test-results/${engineName}-overflow-${label.replace(/[^a-z0-9]/gi, "-")}.png` });
  }
  assert.ok(size.content <= size.viewport + 1, `${label}: ${size.content}px content exceeds ${size.viewport}px screen`);
}


async function revealControls(page) {
  if (await page.locator('.app.reading-mode').count()) {
    await page.locator('.reader-shell').waitFor();
    await page.locator('.japanese-paragraph').first().waitFor();
    if (await page.getByRole('navigation').isVisible()) return;
    await page.keyboard.press('Tab');
    await expect(page.getByRole('navigation')).toBeVisible();
  }
}

async function navigate(page, name) {
  await revealControls(page);
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
}


async function scrollReadingPage(page, context, delta) {
  const before = await page.evaluate(() => window.scrollY);
  const article = await page.locator('.reader-article').boundingBox();
  const start = { x: article.x + 4, y: 400 };
  if (engineName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let step = 1; step <= 4; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x, y: start.y - delta * step / 4 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    // Mobile WebKit has no native wheel/swipe driver in Playwright.
    // Exercise touch intent and its resulting real page scroll together.
    await page.evaluate(({ start, delta }) => {
      const target = document.elementFromPoint(start.x, start.y);
      const pointer = new Event('pointerdown', { bubbles: true });
      Object.defineProperties(pointer, { clientX: { value: start.x }, clientY: { value: start.y } });
      target.dispatchEvent(pointer);
      const move = new Event('touchmove', { bubbles: true });
      Object.defineProperty(move, 'touches', { value: [{ clientX: start.x, clientY: start.y - delta }] });
      target.dispatchEvent(move);
      window.scrollBy(0, delta);
      target.dispatchEvent(new Event('pointercancel', { bubbles: true }));
    }, { start, delta });
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(before);
}

for (const [name, width, height, touch] of [
  ["pc", 1440, 900, false], ["iphone", 390, 844, true],
  ["android", 412, 915, true], ["ipad", 768, 1024, true],
  ["ipad-landscape", 1024, 768, true], ["phone-landscape", 844, 390, true],
  ["small-phone", 320, 568, true],
]) {
  test(`${name}: library, reader lookup, settings and navigation fit`, async () => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(base);
      await page.locator(".book-main").first().waitFor();
      await noOverflow(page, `${name} library`);
      await page.locator('main.screen').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
      await page.screenshot({ path: `test-results/${engineName}-${name}-library.png` });
      await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Sort and View', exact: true })).toBeVisible();
      await page.getByRole('dialog').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
      await noOverflow(page, `${name} library sheet`);
      await page.screenshot({ path: `test-results/${engineName}-${name}-library-sheet.png` });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await navigate(page, 'Reader');
      const word = page.locator(".japanese-paragraph .reader-token").first();
      await word.waitFor();
      await word.click();
      await page.locator(".lookup-popover").waitFor();
      const rect = await page.locator(".lookup-popover").boundingBox();
      assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1, `${name} popup must fit horizontally`);
      assert.ok(rect.y >= -1 && rect.y + rect.height <= height + 1, `${name} popup must fit vertically`);
      await page.screenshot({ path: `test-results/${engineName}-${name}-reader.png` });
      await page.getByRole("button", { name: "Close lookup" }).click();
      await noOverflow(page, `${name} reader`);
      await navigate(page, 'Settings');
      await page.getByText("Ready for offline reading on this device.", { exact: true }).waitFor();
      await noOverflow(page, `${name} settings`);
      for (const name of ["Parsing", "Definitions"]) {
        await page.getByRole("button", { name, exact: true }).click();
        await page.locator(name === "Parsing" ? ".token-settings" : ".definition-page").waitFor();
        await noOverflow(page, `${name} settings`);
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test("phone text fills its centered column without a wide trailing gutter", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader');
    await page.locator('.japanese-paragraph .reader-token').first().waitFor();
    await page.locator('main.screen').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    const metrics = await page.locator('.japanese-paragraph').first().evaluate((paragraph) => {
      const article = paragraph.closest('article').getBoundingClientRect();
      const box = paragraph.getBoundingClientRect();
      const lines = [];
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (let index = 0; index < node.length; index++) {
          const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + 1);
          const rect = range.getBoundingClientRect();
          if (!rect.width) continue;
          let line = lines.find((line) => Math.abs(line.top - rect.top) < 3);
          if (!line) { line = { top: rect.top, right: rect.right }; lines.push(line); }
          line.right = Math.max(line.right, rect.right);
        }
      }
      return { left: box.left - article.left, right: article.right - box.right, fontSize: parseFloat(getComputedStyle(paragraph).fontSize), trailingGaps: lines.slice(0, -1).map((line) => box.right - line.right) };
    });
    assert.ok(Math.abs(metrics.left - metrics.right) < 1, 'text column has equal left and right padding');
    assert.ok(metrics.trailingGaps.length > 2, 'check multiple complete lines');
    assert.ok(metrics.trailingGaps.every((gap) => gap <= metrics.fontSize * 1.5), `complete lines should use the available width: ${JSON.stringify(metrics)}`);
    await page.screenshot({ path: `test-results/${engineName}-phone-margins.png` });
    await noOverflow(page, 'phone text margins');
  } finally { await context.close(); }
});

test("touch paragraph swipes toggle assistance without floating controls or accidental lookup", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader');
    const paragraph = page.locator('.paragraph-wrap').first();
    await paragraph.locator('.reader-token').first().waitFor();
    await expect(paragraph.locator('.assist-peek')).toBeHidden();
    const cdp = engineName === 'chromium' ? await context.newCDPSession(page) : null;
    const swipe = async (dx, dy = 0) => {
      const rect = await paragraph.locator('.japanese-paragraph').boundingBox();
      const start = { x: rect.x + rect.width / 2, y: rect.y + 18 };
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
        for (let step = 1; step <= 4; step++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + dx * step / 4, y: start.y + dy * step / 4 }] });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        // WebKit's Playwright API has no swipe dispatcher or constructible
        // Touch objects. Exercise the same handlers with equivalent event data.
        await paragraph.locator('.japanese-paragraph').evaluate((target, { start, dx, dy }) => {
          const point = (x, y) => ({ identifier: 1, target, clientX: x, clientY: y });
          const first = point(start.x, start.y), last = point(start.x + dx, start.y + dy);
          const dispatch = (type, touches, changedTouches) => {
            const event = new Event(type, { bubbles: true });
            Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: changedTouches } });
            target.dispatchEvent(event);
          };
          dispatch('touchstart', [first], [first]);
          dispatch('touchmove', [last], [last]);
          dispatch('touchend', [], [last]);
        }, { start, dx, dy });
      }
    };
    await swipe(-90);
    await expect(paragraph.locator('.paragraph-translation, .paragraph-romaji')).toHaveCount(0);
    for (let cycle = 0; cycle < 2; cycle++) {
      await swipe(90);
      await expect(paragraph.locator('.paragraph-romaji')).toBeVisible();
      await expect(paragraph.locator('.paragraph-translation')).toHaveCount(0);
      await expect(page.locator('.lookup-popover')).toHaveCount(0);
      await swipe(-90);
      await expect(paragraph.locator('.paragraph-romaji')).toBeVisible();
      await expect(paragraph.locator('.paragraph-translation')).toHaveCount(0);
      await swipe(90);
      await expect(paragraph.locator('.paragraph-translation')).toBeVisible();
      await expect(paragraph.locator('.paragraph-romaji')).toHaveCount(0);
      await swipe(-90);
      await expect(paragraph.locator('.paragraph-translation')).toBeVisible();
      await expect(paragraph.locator('.paragraph-romaji')).toHaveCount(0);
      await swipe(90);
      await expect(paragraph.locator('.paragraph-translation, .paragraph-romaji')).toHaveCount(0);
    }
    await swipe(15, -80);
    await expect(paragraph.locator('.paragraph-translation, .paragraph-romaji')).toHaveCount(0);
    await revealControls(page);
    await page.getByRole('button', { name: 'More reader options', exact: true }).click();
    await page.getByRole('button', { name: 'Pen mode', exact: true }).click();
    await swipe(90);
    await expect(paragraph.locator('.paragraph-translation, .paragraph-romaji')).toHaveCount(0);
  } finally { await context.close(); }
});

test("desktop assistance buttons still toggle translation and romaji", async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader');
    const paragraph = page.locator('.paragraph-wrap').first();
    await revealControls(page);
    await paragraph.getByRole('button', { name: 'Show translation', exact: true }).click();
    await expect(paragraph.locator('.paragraph-translation')).toBeVisible();
    await paragraph.getByRole('button', { name: 'Show romaji', exact: true }).click();
    await expect(paragraph.locator('.paragraph-romaji')).toBeVisible();
  } finally { await context.close(); }
});

for (const width of [320, 390]) {
test(`bulk parallel text on ${width}px touch PWA aligns, validates and persists offline`, async () => {
  const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click();
    await page.getByRole("button", { name: "Add Reading", exact: true }).first().click();
    await page.getByLabel("Title", { exact: true }).fill("Bulk parallel reading");
    const japanese = page.getByRole('textbox', { name: 'Japanese text', exact: true });
    const english = page.getByLabel('English text (optional)', { exact: true });
    const romaji = page.getByLabel('Romaji text (optional)', { exact: true });
    const sentence = '今日は日本の学校で友達と一緒に新しい本を読んでから、日本語で楽しく話しました。';
    await japanese.fill(sentence.repeat(8));
    await english.fill(Array.from({ length: 8 }, (_, i) => `English sentence ${i + 1}.`).join(' '));
    await romaji.fill(Array.from({ length: 8 }, (_, i) => `Romaji sentence ${i + 1}.`).join(' '));
    await page.getByText('Review and correct paragraphs', { exact: true }).click();
    const preview = page.locator('.assistance-block');
    assert.ok(await preview.count() > 1, 'continuous Japanese is grouped automatically');
    await expect(preview.first().locator('textarea').first()).toHaveValue(/English sentence 1/);
    const values = await preview.locator('textarea').evaluateAll((fields) => fields.filter((_, i) => i % 2 === 0).map((field) => field.value).join(' '));
    assert.equal(values, Array.from({ length: 8 }, (_, i) => `English sentence ${i + 1}.`).join(' '));
    await english.fill('Only one sentence.');
    await expect(page.getByRole('alert')).toContainText('English has');
    await expect(page.getByRole('button', { name: 'Add to Library', exact: true })).toBeDisabled();
    // Explicit long paragraphs must stay intact and match by paragraph, even
    // when the translations contain different numbers of sentences.
    await japanese.fill(`${sentence.repeat(8)}\n\n猫がいます。`);
    await english.fill('A long translated paragraph. Another sentence.\n\nThere is a cat.');
    await romaji.fill('Nagai bunshou.\n\nNeko ga imasu.');
    await page.getByText('Review and correct paragraphs', { exact: true }).click();
    await expect(preview).toHaveCount(2);
    await preview.first().getByLabel('English translation', { exact: true }).fill('Corrected translation.');
    await noOverflow(page, 'bulk parallel input');
    await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
    await page.locator('.japanese-paragraph').first().waitFor();
    await navigate(page, 'Library');
    await page.reload();
    const book = page.locator('.book-tile').filter({ hasText: 'Bulk parallel reading' });
    await book.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(english).toHaveValue('Corrected translation.\n\nThere is a cat.');
    await expect(romaji).toHaveValue('Nagai bunshou.\n\nNeko ga imasu.');
    await expect(preview).toHaveCount(2);
    await expect(japanese).toHaveValue(`${sentence.repeat(8)}\n\n猫がいます。`);
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.locator('.japanese-paragraph').first().waitFor();
  } finally { await context.close(); }
});
}

for (const [device, width, touch] of [['iphone', 390, true], ['android', 412, true], ['ipad', 768, true], ['pc', 1440, false]]) {
test(`${device}: long article renders every saved paragraph through the final sentence, including after edit and offline reload`, async () => {
  const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(20000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Settings');
    await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await navigate(page, 'Library');
    await page.getByRole('button', { name: 'Add Reading', exact: true }).first().click();
    await page.getByLabel('Title', { exact: true }).fill('Complete long article');
    const texts = Array.from({ length: 24 }, (_, index) => `第${index + 1}段落。${'今日は日本の学校で友達と一緒に本を読みました。'.repeat(6)}ここまで読めます。`);
    await page.getByRole('textbox', { name: 'Japanese text', exact: true }).fill(texts.join('\n\n'));
    // Explicit references preserve these exact paragraph boundaries.
    await page.getByLabel('English text (optional)', { exact: true }).fill(texts.map((_, index) => `Paragraph ${index + 1}.`).join('\n\n'));
    await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
    const rendered = page.locator('.japanese-paragraph');
    await expect(rendered).toHaveCount(texts.length);
    const assertFullText = async (expected) => {
      await expect(rendered).toHaveCount(expected.length);
      const actual = await rendered.allTextContents();
      assert.deepEqual(actual.map((text) => text.replace(/\u2060/g, '')), expected);
      await rendered.last().scrollIntoViewIfNeeded();
      await expect(rendered.last()).toBeInViewport();
      await noOverflow(page, `${device} complete article`);
    };
    await assertFullText(texts);
    await navigate(page, 'Library');
    await page.locator('.book-tile').filter({ hasText: 'Complete long article' }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Japanese text', exact: true })).toHaveValue(texts.join('\n\n'));
    texts.push('最後の追加段落です。この記事の終わりまで全部読めます。');
    await page.getByRole('textbox', { name: 'Japanese text', exact: true }).fill(texts.join('\n\n'));
    await page.getByLabel('English text (optional)', { exact: true }).fill(texts.map((_, index) => `Paragraph ${index + 1}.`).join('\n\n'));
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await assertFullText(texts);
    const stored = await readImportedData(page);
    const reading = stored.documents.find((document) => document.title === 'Complete long article');
    assert.equal(stored.paragraphs.filter((paragraph) => paragraph.documentId === reading.id).length, texts.length);
    await context.setOffline(true); await page.reload();
    await page.locator('.book-main').filter({ hasText: 'Complete long article' }).click();
    await navigate(page, 'Reader');
    await assertFullText(texts);
    await rendered.last().locator('.reader-token').first().click();
    await expect(page.locator('.lookup-popover')).toBeVisible();
    await expect.poll(async () => {
      const data = await allSavedData(page);
      return data.readingPositions.find((position) => position.documentId === reading.id)?.progress;
    }).toBe(1);
  } finally { await context.close(); }
});
}

test("offline reload preserves a new reading and supports dictionary and vocabulary", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(15000);
    await page.goto(base);
    await page.locator(".book-main").first().waitFor();
    await navigate(page, 'Settings');
    await page.getByText("Ready for offline reading on this device.", { exact: true }).waitFor();
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("button", { name: "Add Reading", exact: true }).first().click();
    await page.getByLabel("Title", { exact: true }).fill("Offline test reading");
    await page.locator("textarea").first().fill("日本の学校で本を読みます。");
    await page.getByRole("button", { name: "Add to Library", exact: true }).click();
    await page.locator(".japanese-paragraph .reader-token").first().click();
    await page.locator(".meaning-line").waitFor();
    await page.getByRole("button", { name: "Save word", exact: true }).click();
    await navigate(page, 'Library');
    await page.reload();
    await page.getByRole("heading", { name: "Offline test reading", exact: true }).waitFor();
    await page.locator(".book-main").filter({ hasText: "Offline test reading" }).click();
    await navigate(page, 'Vocabulary');
    await page.locator(".vocab-row").first().waitFor();
  } finally { await context.close(); }
});

test("a new release waits for Reload to update and preserves the library", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.locator(".book-main").first().waitFor();
    await navigate(page, 'Settings');
    await page.getByText("Ready for offline reading on this device.", { exact: true }).waitFor();
    const original = await page.evaluate(async () => ({
      worker: navigator.serviceWorker.controller.scriptURL,
      caches: await caches.keys(),
    }));
    workerOverride = (await readFile(join(process.cwd(), "dist", "sw.js"), "utf8"))
      .replace(/const VERSION = "[^"]+";/, 'const VERSION = "browser-update-test";');
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await page.getByRole("button", { name: "Reload to update", exact: true }).waitFor();
    assert.ok((await page.evaluate(() => caches.keys())).some((key) => original.caches.includes(key)), "old release remains while update waits");
    await page.getByRole("button", { name: "Reload to update", exact: true }).click();
    await page.locator(".book-main").first().waitFor();
    const keys = await page.evaluate(() => caches.keys());
    assert.ok(keys.some((key) => key.endsWith(":browser-update-test")));
    assert.ok(original.caches.every((key) => !keys.includes(key)), "previous app cache removed after activation");
  } finally { workerOverride = undefined; await context.close(); }
});

async function readImportedData(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open('yomi-reader-v1');
      open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
    });
    const result = {};
    for (const name of ['documents', 'paragraphs', 'chapters', 'decks']) {
      result[name] = await new Promise((resolve, reject) => {
        const request = database.transaction(name).objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
    }
    database.close();
    return result;
  });
}

async function allSavedData(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('yomi-reader-v1');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const tables = {};
    for (const name of db.objectStoreNames) {
      tables[name] = await new Promise((resolve, reject) => {
        const request = db.transaction(name).objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
    }
    db.close(); return tables;
  });
}

async function seedLibrary(page) {
  await page.goto(base); await page.locator('.book-main').first().waitFor();
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => { const r = indexedDB.open('yomi-reader-v1'); r.onsuccess = () => resolve(r.result); });
    const rows = [
      ['alpha', 'Alpha', 'Zoe', '', 'book', 'Journey', 1],
      ['beta', 'Beta', 'Aria', '', 'book', 'Journey', 2],
      ['gamma', 'Gamma', '', 'Science journal', 'article', '', 3],
      ['delta', 'Delta', 'Dana', '', 'essay', '   ', 4],
      ['epsilon', 'Epsilon', '', 'User notes', 'pasted', '', 5],
    ];
    const tx = db.transaction(['documents', 'chapters', 'paragraphs', 'readingPositions'], 'readwrite');
    for (const name of ['documents', 'chapters', 'paragraphs', 'readingPositions']) tx.objectStore(name).clear();
    for (const [id, title, author, source, type, series, month] of rows) {
      const day = `2026-0${month}-01T00:00:00Z`;
      tx.objectStore('documents').put({ id, title, author, source, type, series, createdAt: day, updatedAt: day });
      tx.objectStore('chapters').put({ id: id + '-chapter', documentId: id, title: 'Reading', order: 1 });
      tx.objectStore('paragraphs').put({ id: id + '-paragraph', documentId: id, chapterId: id + '-chapter', order: 1, text: '日本の学校で本を読みます。', referenceTranslation: 'Read at school.', referenceRomaji: 'Nihon no gakkou de hon o yomimasu.' });
    }
    for (const [id, progress, updatedAt] of [['alpha', .4, '2026-06-01'], ['beta', 1, '2026-03-01'], ['delta', .7, '2026-04-05']]) tx.objectStore('readingPositions').put({ documentId: id, paragraphId: id + '-paragraph', progress, updatedAt: updatedAt + 'T00:00:00Z' });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close();
    localStorage.setItem('yomi-reader-deleted-document-ids', JSON.stringify(['kumamoto-article', 'morning-station-story']));
  });
  await page.reload(); await expect(page.locator('.book-main')).toHaveCount(5);
}

for (const [device, width, touch] of [['phone', 390, true], ['desktop', 1440, false]]) {
test(`${device}: Library search, all sorts, views, series, combined filters and offline preference persistence`, async () => {
  const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000); await seedLibrary(page);
    const original = await allSavedData(page);
    const titles = () => page.locator('.book-meta h2').allTextContents();
    const alpha = page.locator('.book-tile').filter({ hasText: 'Alpha' });
    await expect(alpha.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    await expect(alpha.locator('.progress-dots .complete')).toHaveCount(4);
    await expect(page.locator('.book-tile').filter({ hasText: 'Gamma' }).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    const search = page.getByRole('searchbox', { name: 'Search Library' });
    for (const [query, result] of [['ａｌｐｈａ', ['Alpha']], ['SCIENCE', ['Gamma']], ['aria', ['Beta']], ['journey', ['Alpha', 'Beta']], ['no match', []]]) {
      await search.fill(query); await expect.poll(titles).toEqual(result);
    }
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    const dialog = page.getByRole('dialog');
    for (const [name, expected] of [
      ['Title', ['Alpha', 'Beta', 'Delta', 'Epsilon', 'Gamma']],
      ['Author / Source', ['Beta', 'Delta', 'Gamma', 'Epsilon', 'Alpha']],
      ['Date Added', ['Epsilon', 'Delta', 'Gamma', 'Beta', 'Alpha']],
      ['Reading Progress', ['Beta', 'Delta', 'Alpha', 'Epsilon', 'Gamma']],
      ['Recent', ['Alpha', 'Epsilon', 'Delta', 'Beta', 'Gamma']],
    ]) { await dialog.getByRole('radio', { name, exact: true }).check(); await expect.poll(titles).toEqual(expected); }
    await dialog.getByRole('radio', { name: 'Grid', exact: true }).check();
    await expect(page.locator('.library-grid')).toHaveCount(1);
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    await noOverflow(page, `${device} library grid`);
    await page.screenshot({ path: `test-results/${engineName}-${device}-library-grid.png` });
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    await dialog.getByRole('radio', { name: 'Collections', exact: true }).check();
    await expect(page.locator('.library-new-collection')).toBeAttached();
    await dialog.getByRole('radio', { name: 'List', exact: true }).check();
    await dialog.getByRole('switch', { name: 'Group By Series', exact: true }).check();
    await expect(page.locator('.library-series-title')).toHaveText(['Journey2', 'Other readings3']);
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Filter Library', exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'Books', exact: true }).check();
    await dialog.getByRole('checkbox', { name: 'In Progress', exact: true }).check();
    await expect.poll(titles).toEqual(['Alpha']);
    await dialog.getByRole('checkbox', { name: 'Completed', exact: true }).check();
    await expect.poll(titles).toEqual(['Alpha', 'Beta']);
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    await expect(page.locator('.filter-dot')).toHaveCount(1);
    await expect.poll(async () => (await allSavedData(page)).settings[0].library?.filters.status.length).toBe(2);
    await navigate(page, 'Settings'); await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await context.setOffline(true); await page.reload();
    await expect.poll(titles).toEqual(['Alpha', 'Beta']);
    await page.getByRole('button', { name: /Filter Library/ }).click();
    await dialog.getByRole('button', { name: 'All Items', exact: true }).click();
    await dialog.getByRole('button', { name: 'Close sheet', exact: true }).click(); await expect(dialog).toHaveCount(0);
    await expect(page.locator('.book-main')).toHaveCount(5);
    await page.locator('.book-main').filter({ hasText: 'Gamma' }).click();
    await expect(page.locator('.reader-title')).toHaveText('Gamma');
    await expect(page.locator('.japanese-paragraph')).toHaveText('日本の学校で本を読みます。');
    const after = await allSavedData(page);
    for (const name of Object.keys(original).filter((name) => name !== 'settings')) assert.deepEqual(after[name], original[name], `${name} unchanged by library controls`);
  } finally { await context.close(); }
});
}

test('collections can be created, searched, edited, filtered, backed up and deleted without deleting readings', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000); await seedLibrary(page);
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    await page.getByRole('radio', { name: 'Collections', exact: true }).check();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'New collection', exact: true }).click();
    await page.getByLabel('Collection name', { exact: true }).fill('Weekend');
    await page.getByRole('dialog').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    await page.getByRole('checkbox', { name: 'Alpha', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Gamma', exact: true }).check();
    await page.getByRole('button', { name: 'Save collection', exact: true }).click();
    await expect(page.locator('.collection-open')).toContainText('2 items');
    await expect.poll(async () => (await allSavedData(page)).settings[0].library?.collections.length).toBe(1);
    await page.reload(); await expect(page.locator('.collection-open')).toContainText('Weekend');
    await page.locator('.collection-open').click();
    await expect(page.locator('.book-meta h2')).toHaveText(['Alpha', 'Gamma']);
    await page.getByRole('button', { name: 'Edit collection Weekend', exact: true }).click();
    await page.getByLabel('Collection name', { exact: true }).fill('Weekend reads');
    await page.getByRole('checkbox', { name: 'Gamma', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: 'Beta', exact: true }).check();
    await page.getByRole('button', { name: 'Save collection', exact: true }).click();
    await expect(page.locator('.book-meta h2')).toHaveText(['Alpha', 'Beta']);
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    await page.getByRole('radio', { name: 'List', exact: true }).check();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Search Library' }).fill('weekend');
    await expect(page.locator('.book-meta h2')).toHaveText(['Alpha', 'Beta']);
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await page.getByRole('button', { name: 'Filter Library', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Weekend reads', exact: true }).check();
    await expect(page.locator('.book-meta h2')).toHaveText(['Alpha', 'Beta']);
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await navigate(page, 'Settings');
    const downloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download backup', exact: true }).click();
    const download = await downloadEvent; const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(backup.tables.settings[0].library.collections[0].name, 'Weekend reads');
    assert.equal(backup.tables.documents.find((document) => document.id === 'alpha').series, 'Journey');
    await navigate(page, 'Library');
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    await page.getByRole('radio', { name: 'Collections', exact: true }).check();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit collection Weekend reads', exact: true }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Delete collection', exact: true }).click();
    await expect(page.locator('.collection-open')).toHaveCount(0);
    await expect.poll(async () => (await allSavedData(page)).settings[0].library.collections.length).toBe(0);
    assert.equal((await allSavedData(page)).documents.length, 5);
    await noOverflow(page, 'collections');
    await navigate(page, 'Settings');
    await page.getByLabel('Backup file', { exact: true }).setInputFiles({ name: 'library-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.getByRole('checkbox', { name: 'Use this backup’s versions of matching items' }).check();
    await page.getByRole('button', { name: 'Restore backup', exact: true }).click();
    await page.getByText('Backup restored. Your readings, progress, and study data are available on this device.', { exact: true }).waitFor();
    await navigate(page, 'Library');
    await expect(page.locator('.book-meta h2')).toHaveText(['Alpha', 'Beta']);
    assert.equal((await allSavedData(page)).settings[0].library.collections[0].name, 'Weekend reads');
  } finally { await context.close(); }
});

test('series metadata can be assigned through Edit while keeping reading text, type and saved progress', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000); await seedLibrary(page);
    const before = await allSavedData(page);
    await page.locator('.book-tile').filter({ hasText: 'Alpha' }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Series (optional)', { exact: true })).toHaveValue('Journey');
    await page.getByLabel('Series (optional)', { exact: true }).fill('Travel');
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.locator('.japanese-paragraph').first().waitFor();
    await navigate(page, 'Library');
    await page.getByRole('button', { name: 'Sort and View', exact: true }).click();
    await page.getByRole('switch', { name: 'Group By Series', exact: true }).check();
    await expect(page.locator('.library-series-title')).toHaveText(['Travel1', 'Journey1', 'Other readings3']);
    const after = await allSavedData(page);
    assert.equal(after.documents.find((document) => document.id === 'alpha').series, 'Travel');
    assert.equal(after.documents.find((document) => document.id === 'alpha').type, 'book');
    assert.deepEqual(after.readingPositions, before.readingPositions);
    assert.deepEqual(after.paragraphs, before.paragraphs);
  } finally { await context.close(); }
});

test('Library sheets trap focus, respect safe areas, dismiss with Escape, scrim and swipe, and support dark mode', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000); await seedLibrary(page);
    const trigger = page.getByRole('button', { name: 'Sort and View', exact: true });
    await trigger.click(); const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    assert.ok(await dialog.evaluate((element) => element.matches(':modal')));
    await dialog.evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    const box = await dialog.boundingBox(); assert.ok(box.height >= 844 * .5 && box.height <= 844 * .66 && Math.abs(box.y + box.height - 844) < 2);
    for (let i = 0; i < 15; i++) { await page.keyboard.press('Tab'); assert.ok(await dialog.evaluate((element) => element.contains(document.activeElement))); }
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
    await trigger.click(); await page.mouse.click(10, 20); await expect(dialog).toHaveCount(0);
    await trigger.click();
    await page.locator('.library-sheet-header').evaluate((header) => {
      const box = header.getBoundingClientRect();
      for (const [type, y] of [['touchstart', box.y + 10], ['touchend', box.y + 140]]) {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, { touches: { value: [{ clientX: 100, clientY: y }] }, changedTouches: { value: [{ clientX: 100, clientY: y }] } }); header.dispatchEvent(event);
      }
    });
    await expect(dialog).toHaveCount(0);
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    await page.evaluate(async () => {
      const db = await new Promise((resolve) => { const r = indexedDB.open('yomi-reader-v1'); r.onsuccess = () => resolve(r.result); });
      const current = await new Promise((resolve) => { const r = db.transaction('settings').objectStore('settings').get('reader'); r.onsuccess = () => resolve(r.result); });
      const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put({ ...current, theme: 'dark' }); await new Promise((resolve) => { tx.oncomplete = resolve; }); db.close();
    });
    await page.reload(); await trigger.click();
    assert.equal(await dialog.evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(23, 25, 28)');
    await noOverflow(page, 'dark library sheet');
    await page.screenshot({ path: `test-results/${engineName}-library-dark-sheet.png` });
  } finally { await context.close(); }
});

test('Jiyomi and legacy addresses share existing readings, progress and study data; both work offline', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await page.getByRole('button', { name: 'Add Reading', exact: true }).first().click();
    await page.getByLabel('Title', { exact: true }).fill('Preserved Jiyomi reading');
    await page.locator('textarea').first().fill('日本の学校で本を読みます。\n\n日本の本です。');
    await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
    await page.locator('.japanese-paragraph .reader-token').first().click();
    await page.locator('.meaning-line').waitFor();
    await page.getByRole('button', { name: 'Save word', exact: true }).click();
    await navigate(page, 'Settings');
    await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    const original = await allSavedData(page);
    assert.ok(original.readingPositions.length && original.vocabulary.length);
    await page.goto(new URL('/jiyomi/', base).href);
    await page.locator('.book-main').first().waitFor();
    await expect(page).toHaveTitle('Jiyomi');
    assert.deepEqual(await allSavedData(page), original);
    await navigate(page, 'Settings');
    await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    const identity = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]').href;
      const manifest = await (await fetch(link)).json();
      return { id: new URL(manifest.id, location.origin).href, scope: new URL(manifest.scope, link).pathname };
    });
    assert.equal(identity.id, new URL('/', base).href);
    assert.equal(identity.scope, '/jiyomi/');
    await context.setOffline(true);
    for (const url of [base, new URL('/jiyomi/', base).href]) {
      await page.goto(url); await page.getByRole('heading', { name: 'Preserved Jiyomi reading', exact: true }).waitFor();
      assert.deepEqual(await allSavedData(page), original);
    }
  } finally { await context.close(); }
});

test('full library backup previews, rejects invalid data and restores all stores without duplicates or deleting other readings', async () => {
  const source = await browser.newContext(), destination = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await source.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Settings');
    // Populate every optional store in this isolated test browser, including reviewed cards and pen data.
    await page.evaluate(async () => {
      const db = await new Promise((resolve) => { const r = indexedDB.open('yomi-reader-v1'); r.onsuccess = () => resolve(r.result); });
      const get = (name) => new Promise((resolve) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); });
      const paragraph = (await get('paragraphs'))[0], now = new Date().toISOString();
      const location = { documentId: paragraph.documentId, chapterId: paragraph.chapterId, paragraphId: paragraph.id };
      const rows = {
        vocabulary: { id: 'backup-vocab', expression: '日本', ...location, createdAt: now, updatedAt: now, reviewCount: 3, correctCount: 2, incorrectCount: 1 },
        reviews: { id: 'backup-review', vocabularyId: 'backup-vocab', rating: 'good', createdAt: now },
        tokenOverrides: { id: 'backup-token', documentId: paragraph.documentId, expression: '日本', mode: 'keep', createdAt: now, updatedAt: now },
        translations: { id: 'backup-translation', text: '日本', translation: 'Japan', provider: 'local', sourceLanguage: 'ja', targetLanguage: 'en', createdAt: now },
        annotations: { id: 'backup-note', ...location, kind: 'note', text: '日本', characterStart: 0, characterEnd: 2, note: 'Keep this note', createdAt: now, updatedAt: now },
        penStrokes: { id: 'backup-pen', ...location, color: '#123456', size: 2, tool: 'pen', points: [[.1, .2], [.3, .4]], createdAt: now },
        readingPositions: { documentId: paragraph.documentId, paragraphId: paragraph.id, progress: .42, updatedAt: now },
      };
      const settings = (await get('settings'))[0]; rows.settings = { ...settings, fontSize: 27 };
      const tx = db.transaction(Object.keys(rows), 'readwrite');
      for (const [name, row] of Object.entries(rows)) tx.objectStore(name).put(row);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close();
      localStorage.setItem('yomi-reader-deleted-document-ids', JSON.stringify(['previously-deleted-story']));
    });
    const original = await allSavedData(page);
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download backup', exact: true }).click();
    const download = await downloadEvent;
    assert.match(download.suggestedFilename(), /^jiyomi-backup-.*\.json$/);
    const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(backup.format, 'jiyomi-backup'); assert.deepEqual(backup.tables, original);
    assert.deepEqual(backup.deletedDocumentIds, ['previously-deleted-story']);
    const target = await destination.newPage(); target.setDefaultTimeout(15000);
    await target.goto(new URL('/jiyomi/', base).href); await target.locator('.book-main').first().waitFor();
    await target.getByRole('button', { name: 'Add Reading', exact: true }).first().click();
    await target.getByLabel('Title', { exact: true }).fill('Keep destination reading');
    await target.locator('textarea').first().fill('本です。');
    await target.getByRole('button', { name: 'Add to Library', exact: true }).click();
    await target.locator('.japanese-paragraph .reader-token').first().waitFor();
    await navigate(target, 'Settings');
    const before = await allSavedData(target);
    const input = target.getByLabel('Backup file', { exact: true });
    const upload = (data) => input.setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await upload({ ...backup, tables: { ...backup.tables, readingPositions: [{ ...backup.tables.readingPositions[0], progress: 2 }] } });
    await expect(target.getByRole('alert')).toContainText('Invalid reading progress');
    assert.deepEqual(await allSavedData(target), before);
    await upload(backup);
    const restore = target.getByRole('button', { name: 'Restore backup', exact: true });
    await expect(restore).toBeDisabled();
    assert.deepEqual(await allSavedData(target), before, 'preview must not alter storage');
    await target.getByRole('checkbox', { name: 'Use this backup’s versions of matching items' }).check();
    await restore.click();
    await target.getByText('Backup restored. Your readings, progress, and study data are available on this device.', { exact: true }).waitFor();
    const restored = await allSavedData(target);
    for (const [name, rows] of Object.entries(original)) {
      const key = name === 'readingPositions' ? 'documentId' : 'id';
      for (const row of rows) assert.deepEqual(restored[name].find((item) => item[key] === row[key]), row, `${name} record restored exactly`);
    }
    assert.ok(restored.documents.some((row) => row.title === 'Keep destination reading'));
    await noOverflow(target, 'backup restore');
    await upload(backup);
    await target.getByRole('checkbox', { name: 'Use this backup’s versions of matching items' }).check();
    await restore.click();
    await target.getByText('Backup restored. Your readings, progress, and study data are available on this device.', { exact: true }).waitFor();
    assert.deepEqual(await allSavedData(target), restored, 'repeat restore is idempotent');
    await target.reload(); await target.locator('.book-main').first().waitFor();
    assert.deepEqual(await allSavedData(target), restored, 'relaunch must not clear restored vocabulary');
  } finally { await source.close(); await destination.close(); }
});

test('spreadsheet CSV import previews grouped stories, preserves quoted Unicode and assistance offline', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    const original = await readImportedData(page);
    await navigate(page, 'Settings');
    await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await context.setOffline(true);
    await navigate(page, 'Library');
    await page.getByRole('button', { name: 'Import spreadsheet', exact: true }).click();
    const csv = '\ufeffTitle,Japanese,Translation,Romaji,Author,Source,Chapter\r\n"CSV story","今日は「本」を読みます。","Today, I read a ""book"".","Kyou wa hon o yomimasu.",Reader,Notes,First\r\n,"日本語を\n勉強します。",Study Japanese.,Nihongo o benkyou shimasu.,,,\r\nSecond story,学校へ行きます。,I go to school.,Gakkou e ikimasu.,,,\r\n';
    await page.getByLabel('Spreadsheet file', { exact: true }).setInputFiles({ name: 'readings.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.getByText('2 readings · 3 paragraphs', { exact: true })).toBeVisible();
    assert.equal((await readImportedData(page)).documents.length, original.documents.length, 'preview must not save anything');
    await noOverflow(page, 'spreadsheet mobile preview');
    await page.screenshot({ path: `test-results/${engineName}-spreadsheet-import.png`, fullPage: true });
    await page.getByRole('button', { name: 'Import 2 readings', exact: true }).click();
    await page.locator('.book-main').filter({ hasText: 'CSV story' }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: 'Second story', exact: true }).waitFor();
    const saved = await readImportedData(page);
    assert.equal(saved.documents.length, original.documents.length + 2);
    const story = saved.documents.find((document) => document.title === 'CSV story');
    assert.equal(story.author, 'Reader'); assert.equal(story.source, 'Notes');
    const paragraphs = saved.paragraphs.filter((paragraph) => paragraph.documentId === story.id).sort((a, b) => a.order - b.order);
    assert.equal(paragraphs.length, 2);
    assert.equal(paragraphs[0].referenceTranslation, 'Today, I read a "book".');
    assert.equal(paragraphs[0].referenceRomaji, 'Kyou wa hon o yomimasu.');
    assert.equal(paragraphs[1].text, '日本語を\n勉強します。');
    assert.equal(paragraphs[0].chapterId, paragraphs[1].chapterId);
    assert.ok(saved.decks.some((deck) => deck.documentId === story.id));
    await page.locator('.book-main').filter({ hasText: 'CSV story' }).click();
    await navigate(page, 'Reader');
    await expect(page.locator('.japanese-paragraph').first()).toHaveText('今日は「本」を読みます。');
  } finally { await context.close(); }
});

test('spreadsheet XLSX import selects worksheets and preserves paragraph order, chapters and reference text', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await page.getByRole('button', { name: 'Import spreadsheet', exact: true }).click();
    const workbook = excelFixture([
      { name: 'Instructions', rows: [['Notes'], ['Choose Stories to import.']] },
      { name: 'Stories', rows: [
        ['タイトル', '日本語', '英訳', 'ローマ字', '章', '出典'],
        ['Excel story', '日本の学校です。', 'A Japanese school.', 'Nihon no gakkou desu.', 'One', '001'],
        ['', '今日は雨です。', 'It is raining today.', 'Kyou wa ame desu.', 'Two', ''],
      ] },
    ]);
    await page.getByLabel('Spreadsheet file', { exact: true }).setInputFiles({ name: 'readings.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook });
    await page.getByLabel('Worksheet', { exact: true }).selectOption({ label: 'Stories' });
    await expect(page.getByText('1 reading · 2 paragraphs', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Import 1 reading', exact: true }).click();
    await page.locator('.book-main').filter({ hasText: 'Excel story' }).waitFor();
    const saved = await readImportedData(page);
    const document = saved.documents.find((document) => document.title === 'Excel story');
    assert.equal(document.source, '001');
    const paragraphs = saved.paragraphs.filter((paragraph) => paragraph.documentId === document.id).sort((a, b) => a.order - b.order);
    assert.deepEqual(paragraphs.map((paragraph) => paragraph.text), ['日本の学校です。', '今日は雨です。']);
    assert.equal(paragraphs[1].referenceTranslation, 'It is raining today.');
    assert.equal(paragraphs[1].referenceRomaji, 'Kyou wa ame desu.');
    assert.deepEqual(saved.chapters.filter((chapter) => chapter.documentId === document.id).sort((a, b) => a.order - b.order).map((chapter) => chapter.title), ['One', 'Two']);
    await page.locator('.book-main').filter({ hasText: 'Excel story' }).click();
    await navigate(page, 'Reader');
    const paragraph = page.locator('.paragraph-wrap').first();
    await revealControls(page);
    await paragraph.getByRole('button', { name: 'Show translation', exact: true }).click();
    await expect(paragraph.locator('.paragraph-translation')).toHaveText('A Japanese school.');
    await paragraph.getByRole('button', { name: 'Show romaji', exact: true }).click();
    await expect(paragraph.locator('.paragraph-romaji')).toHaveText('Nihon no gakkou desu.');
  } finally { await context.close(); }
});

test('spreadsheet import validates rows and files and supports headerless TSV column mapping', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    const original = await readImportedData(page);
    await page.getByRole('button', { name: 'Import spreadsheet', exact: true }).click();
    const upload = async (name, text) => page.getByLabel('Spreadsheet file', { exact: true }).setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await upload('old.xls', 'not an Excel workbook');
    await expect(page.getByRole('alert')).toContainText('Save older .xls files as .xlsx first');
    await upload('bad.csv', 'Japanese,Translation\n"unterminated');
    await expect(page.getByRole('alert')).toContainText('invalid CSV');
    await upload('missing.csv', 'Japanese,Translation\n本を読みます。,Read a book.\n,Missing Japanese');
    await expect(page.getByRole('alert')).toContainText('Row 3 has no Japanese text');
    await expect(page.getByRole('button', { name: 'Import 1 reading', exact: true })).toBeDisabled();
    await page.getByLabel('Translation (optional)', { exact: true }).selectOption('0');
    await expect(page.getByRole('alert')).toContainText('different spreadsheet column');
    assert.equal((await readImportedData(page)).documents.length, original.documents.length);
    await upload('TSV reading.tsv', '本を読みます。\tRead a book.\tHon o yomimasu.\n学校へ行きます。\tGo to school.\tGakkou e ikimasu.');
    await page.getByLabel('First row contains column headings', { exact: true }).uncheck();
    await page.getByLabel('Japanese text (required)', { exact: true }).selectOption('0');
    await page.getByLabel('Translation (optional)', { exact: true }).selectOption('1');
    await page.getByLabel('Romaji (optional)', { exact: true }).selectOption('2');
    await expect(page.getByText('1 reading · 2 paragraphs', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Import 1 reading', exact: true }).click();
    await page.locator('.book-main').filter({ hasText: 'TSV reading' }).waitFor();
    const saved = await readImportedData(page);
    assert.equal(saved.documents.length, original.documents.length + 1);
    const document = saved.documents.find((document) => document.title === 'TSV reading');
    const paragraphs = saved.paragraphs.filter((paragraph) => paragraph.documentId === document.id);
    assert.equal(paragraphs.length, 2);
    assert.equal(paragraphs.find((paragraph) => paragraph.order === 1).referenceRomaji, 'Hon o yomimasu.');
  } finally { await context.close(); }
});


for (const [device, width, touch] of [['pc', 1440, false], ['iphone', 390, true], ['ipad', 768, true], ['android', 412, true]]) {
test(`${device}: study file imports complete texts and vocabulary plus phrase cards offline with stable context links`, async () => {
  const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const file = JSON.parse(await readFile(new URL('../public/jiyomi-study-example.json', import.meta.url), 'utf8'));
    const article = file.articles[0];
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Settings'); await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await context.setOffline(true); await navigate(page, 'Library');
    const original = await allSavedData(page);
    await page.getByRole('button', { name: 'Import study file', exact: true }).click();
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download AI prompt', exact: true }).click();
    const download = await downloadEvent;
    assert.match(await readFile(await download.path(), 'utf8'), /JAPANESE ARTICLE FOLLOWS/);
    const upload = () => page.getByLabel('Study file', { exact: true }).setInputFiles({ name: 'study.jiyomi.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await upload();
    await expect(page.getByRole('status')).toContainText('1 article · 2 paragraphs · 2 vocabulary cards · 2 phrase cards');
    assert.deepEqual(await allSavedData(page), original, 'preview must not save data');
    await noOverflow(page, `${device} study preview`);
    await page.getByRole('button', { name: 'Import study file', exact: true }).click();
    await expect(page.locator('.reader-title')).toHaveText(article.title);
    const paragraphs = page.locator('.japanese-paragraph');
    await expect(paragraphs).toHaveCount(2);
    assert.deepEqual((await paragraphs.allTextContents()).map((text) => text.replace(/\u2060/g, '')), article.paragraphs.map((p) => p.japanese));
    const saved = await allSavedData(page);
    const document = saved.documents.find((row) => row.title === article.title);
    assert.ok(document.studyImportId);
    assert.equal(saved.documents.length, original.documents.length + 1);
    const rows = saved.paragraphs.filter((row) => row.documentId === document.id).sort((a, b) => a.order - b.order);
    assert.deepEqual(rows.map((row) => row.referenceTranslation), article.paragraphs.map((row) => row.english));
    assert.deepEqual(rows.map((row) => row.referenceRomaji), article.paragraphs.map((row) => row.romaji));
    const cards = saved.vocabulary.filter((card) => card.documentId === document.id);
    assert.equal(cards.length, 4);
    for (const card of cards) {
      const source = rows.find((row) => row.id === card.paragraphId);
      assert.equal(source.text.slice(card.characterStart, card.characterEnd), card.expression);
      assert.equal(card.deckId, `deck-${document.id}`);
    }
    await page.locator('.reader-article').evaluate((element) => { element.style.minHeight = '2400px'; });
    await page.evaluate(() => window.scrollTo(0, 500));
    assert.ok(await page.evaluate(() => window.scrollY > 100), 'enter flashcards from a scrolled reading');
    await page.locator('.nav-link[aria-label="Flashcards"]').evaluate((button) => button.click());
    await expect(page.locator('.flashcard-header')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const header = await page.locator('.flashcard-header').boundingBox();
    assert.ok(header.y >= 0 && header.y + header.height <= 900, 'flashcard heading and options open inside the viewport');
    await expect.poll(() => page.locator('.screen').evaluate((element) => getComputedStyle(element).transform)).toBe('none');
    await page.locator('.flashcard').evaluate((element) => { element.style.minHeight = '1600px'; });
    await page.evaluate(() => window.scrollTo(0, 500));
    assert.ok(await page.evaluate(() => window.scrollY > 100), 'scroll through a tall flashcard');
    await expect.poll(async () => {
      const pinnedHeader = await page.locator('.flashcard-header').boundingBox();
      return pinnedHeader.y >= 0 && pinnedHeader.y <= 1;
    }, { message: 'flashcard header stays pinned after the screen entrance animation' }).toBe(true);
    await page.getByLabel('Flashcard options', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'View in context', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
    assert.ok(await page.evaluate(() => window.scrollY > 100), 'using pinned options does not scroll the card back to the top');
    await page.keyboard.press('Escape');
    const pinnedControls = await page.locator('.flashcard-controls').boundingBox();
    const shellNavigation = await page.getByRole('navigation').boundingBox();
    const availableBottom = width <= 820 ? shellNavigation.y : 900;
    assert.ok(pinnedControls.y > 0 && pinnedControls.y + pinnedControls.height <= availableBottom,
      'card arrows and counter remain in view above the bottom navigation');
    await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
    await page.getByRole('button', { name: 'Next card', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('2 / 4');
    await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    assert.ok(await page.evaluate(() => window.scrollY > 100), 'pinned next arrow keeps the current scroll position');
    await page.getByRole('button', { name: 'Previous card', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
    await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    await page.locator('.flashcard').evaluate((element) => element.style.removeProperty('min-height'));
    await page.evaluate(() => window.scrollTo(0, 0));
    if (touch) {
      const flashcard = page.locator('.flashcard');
      const swipe = async (dx, dy = 0, cancel = false) => {
        await flashcard.scrollIntoViewIfNeeded();
        const box = await flashcard.boundingBox();
        const countBefore = await page.locator('.flashcard-count').textContent();
        const offset = () => flashcard.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);
        const start = { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 160) };
        if (engineName === 'chromium') {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
          for (let step = 1; step <= 5; step++) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + dx * step / 5, y: start.y + dy * step / 5 }] });
          }
          if (Math.abs(dx) > 10 && dy === 0) {
            await expect.poll(async () => Math.abs(await offset() - dx) < 3).toBe(true);
            await expect(page.locator('.flashcard-count')).toHaveText(countBefore);
          }
          await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
          await cdp.detach();
        } else {
          await flashcard.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: start.x, clientY: start.y });
          await flashcard.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: start.x + dx, clientY: start.y + dy });
          if (Math.abs(dx) > 10 && dy === 0) {
            await expect.poll(async () => Math.abs(await offset() - dx) < 3).toBe(true);
            await expect(page.locator('.flashcard-count')).toHaveText(countBefore);
          }
          await flashcard.dispatchEvent(cancel ? 'pointercancel' : 'pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: start.x + dx, clientY: start.y + dy });
          await flashcard.dispatchEvent('click', { detail: 1 });
        }
        await expect(flashcard).not.toHaveAttribute('data-sliding', 'true');
        await expect.poll(async () => Math.abs(await offset()) < 1).toBe(true);
      };
      await flashcard.tap();
      await expect(page.locator('.flashcard-answer')).toBeVisible();
      await swipe(-100);
      await expect(page.locator('.flashcard-count')).toHaveText('2 / 4');
      await expect(page.locator('.flashcard > span')).toBeVisible();
      await swipe(100);
      await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
      await swipe(100);
      await expect(page.locator('.flashcard-count')).toHaveText('4 / 4');
      await swipe(-100);
      await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
      await swipe(-20);
      await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
      await expect(page.locator('.flashcard > span')).toBeVisible();
      await swipe(-100, 0, true);
      await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
      await expect(page.locator('.flashcard > span')).toBeVisible();
      await swipe(15, -100);
      await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
      await expect(page.locator('.flashcard > span')).toBeVisible();
    }
    await page.getByRole('button', { name: 'Next card', exact: true }).evaluate((button) => {
      button.click();
      button.click();
    });
    await expect(page.locator('.flashcard-count')).toHaveText('2 / 4');
    await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    await page.getByRole('button', { name: 'Previous card', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
    await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Next card', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('2 / 4');
    await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    await page.getByRole('button', { name: 'Previous card', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('1 / 4');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const expressions = new Set();
    for (let i = 0; i < 4; i++) {
      const expression = await page.locator('.flashcard > span').textContent();
      expressions.add(expression);
      const input = article.flashcards.find((card) => card.expression === expression);
      assert.ok(input);
      await page.locator('.flashcard').click();
      await expect(page.locator('.flashcard-answer')).toContainText(input.meaning);
      await expect(page.locator('.flashcard-answer')).toContainText(input.reading);
      await expect(page.locator('.flashcard-answer')).toContainText(input.sentenceEnglish);
      if (input.note) await expect(page.locator('.flashcard-answer')).toContainText(input.note);
      await noOverflow(page, `${device} imported flashcard`);
      await page.getByRole('button', { name: 'Next card', exact: true }).click();
      await expect(page.locator('.flashcard')).not.toHaveAttribute('data-sliding', 'true');
    }
    assert.equal(expressions.size, 4);
    const expression = await page.locator('.flashcard > span').textContent();
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeHidden();
    await page.getByLabel('Flashcard options', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeHidden();
    await page.getByLabel('Flashcard options', { exact: true }).click();
    await page.getByRole('button', { name: 'View in context', exact: true }).click();
    await expect(page.locator('.context-target').first()).toBeVisible();
    await expect(page.locator('.reader-title')).toHaveText(article.title);
    const card = cards.find((card) => card.expression === expression);
    await expect(page.locator(`[data-paragraph-id="${card.paragraphId}"] .japanese-paragraph`)).toContainText(expression);
    await navigate(page, 'Vocabulary'); await expect(page.locator('.vocab-row')).toHaveCount(4);
    await page.reload(); await page.locator('.book-main').filter({ hasText: article.title }).click();
    await navigate(page, 'Flashcards'); await expect(page.locator('.flashcard')).toBeVisible();
    if (device === 'pc') {
      await page.evaluate(async (id) => {
        const db = await new Promise((resolve) => { const r = indexedDB.open('yomi-reader-v1'); r.onsuccess = () => resolve(r.result); });
        const stored = await new Promise((resolve) => { const r = db.transaction('vocabulary').objectStore('vocabulary').get(id); r.onsuccess = () => resolve(r.result); });
        const tx = db.transaction('vocabulary', 'readwrite'); tx.objectStore('vocabulary').put({ ...stored, reviewCount: 5, correctCount: 4, incorrectCount: 1 });
        await new Promise((resolve) => { tx.oncomplete = resolve; }); db.close();
      }, cards[0].id);
      const beforeRetry = await allSavedData(page);
      await navigate(page, 'Library'); await page.getByRole('button', { name: 'Import study file', exact: true }).click();
      await upload(); await page.getByRole('button', { name: 'Import study file', exact: true }).click();
      await page.locator('.japanese-paragraph').first().waitFor();
      assert.deepEqual(await allSavedData(page), beforeRetry, 'reimport keeps existing readings, progress, cards and reviews');
      await navigate(page, 'Settings');
      const backupEvent = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download backup', exact: true }).click();
      const backupDownload = await backupEvent;
      const backup = await readFile(await backupDownload.path(), 'utf8');
      const destination = await browser.newContext();
      try {
        const other = await destination.newPage(); other.setDefaultTimeout(15000);
        await other.goto(base); await other.locator('.book-main').first().waitFor();
        await navigate(other, 'Settings');
        await other.getByLabel('Backup file', { exact: true }).setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
        await other.getByRole('checkbox', { name: 'Use this backup’s versions of matching items' }).check();
        await other.getByRole('button', { name: 'Restore backup', exact: true }).click();
        await other.getByText('Backup restored. Your readings, progress, and study data are available on this device.', { exact: true }).waitFor();
        const restored = await allSavedData(other);
        assert.deepEqual(restored.vocabulary, JSON.parse(JSON.stringify(beforeRetry.vocabulary)));
        assert.deepEqual(restored.documents.find((row) => row.id === document.id), JSON.parse(JSON.stringify(document)));
      } finally { await destination.close(); }
    }
  } finally { await context.close(); }
});
}

test('study import rejects broken references and rolls back a storage failure before a successful retry', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    const original = await allSavedData(page);
    const file = JSON.parse(await readFile(new URL('../public/jiyomi-study-example.json', import.meta.url), 'utf8'));
    await page.getByRole('button', { name: 'Import study file', exact: true }).click();
    const upload = (input) => page.getByLabel('Study file', { exact: true }).setInputFiles({ name: 'study.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input)) });
    const bad = structuredClone(file); bad.articles[0].flashcards[0].paragraphId = 'absent';
    await upload(bad); await expect(page.getByRole('alert')).toContainText('does not exist');
    await expect(page.getByRole('button', { name: 'Import study file', exact: true })).toBeDisabled();
    assert.deepEqual(await allSavedData(page), original);
    await page.getByText('Paste JSON instead', { exact: true }).click();
    await page.getByLabel('Study JSON', { exact: true }).fill('```json\n' + JSON.stringify(file) + '\n```');
    await page.getByRole('button', { name: 'Preview pasted JSON', exact: true }).click();
    await page.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      window.rejectStudyCards = true;
      IDBObjectStore.prototype.add = function(value, ...args) {
        if (this.name === 'vocabulary' && value.itemType && window.rejectStudyCards) throw new DOMException('Simulated study-card write failure', 'DataError');
        return add.call(this, value, ...args);
      };
    });
    await page.getByRole('button', { name: 'Import study file', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Import failed');
    assert.deepEqual(await allSavedData(page), original, 'failed card writes roll back article, paragraphs and deck too');
    await page.evaluate(() => { window.rejectStudyCards = false; });
    await page.getByRole('button', { name: 'Import study file', exact: true }).click();
    await expect(page.locator('.reader-title')).toHaveText(file.articles[0].title);
    const saved = await allSavedData(page);
    assert.equal(saved.documents.length, original.documents.length + 1);
    assert.equal(saved.vocabulary.length, original.vocabulary.length + 4);
  } finally { await context.close(); }
});

test('reading settings update the page live and persist themes, spacing, brightness and writing direction offline', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Settings'); await page.getByText('Ready for offline reading on this device.', { exact: true }).waitFor();
    await navigate(page, 'Reader'); await page.locator('.japanese-paragraph').first().waitFor();
    await revealControls(page);
    await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Reading settings' });
    await expect(sheet.getByRole('tab', { name: 'Font', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(sheet.getByRole('slider', { name: 'Application brightness' })).toBeVisible();
    const article = page.locator('.reader-article');
    const canvas = page.locator('.app.reading-mode');
    await sheet.getByRole('button', { name: 'Increase size' }).click();
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('font-size', '24px');
    const available = sheet.getByRole('group', { name: 'Latin font' }).getByRole('button');
    if (await available.count() > 1) {
      const name = await available.nth(1).innerText();
      await available.nth(1).click();
      await expect(article).toHaveCSS('font-family', new RegExp(name.trim().split('\n').at(-1)));
    }
    await sheet.getByRole('button', { name: /^Spacing/ }).click();
    await sheet.getByRole('button', { name: 'Increase word spacing' }).click();
    await sheet.getByRole('button', { name: 'Increase character spacing' }).click();
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('word-spacing', '0.6px');
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('letter-spacing', '0.24px');
    await sheet.getByRole('button', { name: 'Reset to default' }).click();
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('letter-spacing', /^(normal|0px)$/);
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('font-size', '24px');
    await sheet.getByRole('button', { name: 'Back to settings tabs' }).click();
    await sheet.getByRole('tab', { name: 'Layout' }).click();
    await sheet.getByRole('button', { name: 'Mint', exact: true }).click();
    await expect(canvas).toHaveCSS('background-color', 'rgb(196, 229, 218)');
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(196, 229, 218)');
    await expect(page.locator('.shell-nav')).toHaveCSS('background-color', 'rgb(196, 229, 218)');
    await expect(article).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(article).toHaveCSS('box-shadow', 'none');
    await sheet.getByRole('checkbox', { name: 'Update Page Using System Theme' }).check();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(canvas).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await sheet.getByRole('button', { name: 'Sepia', exact: true }).click();
    await expect(sheet.getByRole('checkbox', { name: 'Update Page Using System Theme' })).not.toBeChecked();
    await sheet.getByRole('button', { name: 'Justified', exact: true }).click();
    await expect(page.locator('.japanese-paragraph').first()).toHaveCSS('text-align', 'justify');
    const count = await page.locator('.japanese-paragraph').count();
    await sheet.getByRole('button', { name: 'Vertical', exact: true }).click();
    await expect(article).toHaveCSS('writing-mode', 'vertical-rl');
    await expect(page.locator('.japanese-paragraph')).toHaveCount(count);
    const scrollable = await page.locator('.reader-viewport-vertical').evaluate((element) => element.scrollWidth > element.clientWidth);
    assert.ok(scrollable, 'vertical columns fit in a horizontally scrollable reading area');
    await sheet.getByRole('tab', { name: 'Themes' }).click();
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'Theme name' }).fill('Study at night');
    await sheet.getByRole('button', { name: 'Save theme', exact: true }).click();
    await sheet.getByRole('button', { name: /^Low Vision/ }).click();
    await expect(canvas).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await sheet.getByRole('button', { name: 'Study at night', exact: true }).click();
    await expect(canvas).toHaveCSS('background-color', 'rgb(250, 240, 215)');
    await sheet.getByRole('tab', { name: 'More' }).click();
    await sheet.getByRole('button', { name: /^Reading Ruler/ }).click();
    await sheet.getByRole('button', { name: 'Single line', exact: true }).click();
    await expect(page.locator('.reading-ruler.vertical.single')).toBeVisible();
    await sheet.getByRole('button', { name: 'Back to settings tabs' }).click();
    await sheet.getByRole('button', { name: /^Reading Progress/ }).click();
    await sheet.getByRole('button', { name: 'Percentage completed', exact: true }).click();
    await sheet.getByRole('button', { name: 'Decrease application brightness' }).click();
    await expect(article).toHaveCSS('filter', 'brightness(0.95)');
    await page.screenshot({ path: `test-results/${engineName}-reading-settings.png` });
    await sheet.getByRole('button', { name: 'Close Reading settings' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reading settings', exact: true })).toBeFocused();
    await expect.poll(async () => (await allSavedData(page)).settings[0].reading?.brightness).toBe(.95);
    await context.setOffline(true); await page.reload(); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader'); await expect(article).toHaveCSS('writing-mode', 'vertical-rl');
    await expect(article).toHaveCSS('filter', 'brightness(0.95)');
    await expect(page.locator('.reader-progress')).toBeVisible();
    await expect(page.locator('.japanese-paragraph')).toHaveCount(count);
  } finally { await context.close(); }
});

test('reader toolbar navigates chapters and search results and retains notebook bookmarks', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader'); await page.locator('.japanese-paragraph').first().waitFor();
    await revealControls(page);
    await page.getByRole('button', { name: 'Table of contents' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Article 1', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Search document', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search this document' }).fill('半導体');
    const match = page.getByRole('dialog').locator('.reader-panel-row').last();
    await expect(match).toBeVisible();
    await match.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Notebook', exact: true }).click();
    await page.getByRole('button', { name: 'Bookmark this location', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Remove bookmark here', exact: true })).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => Object.values((await allSavedData(page)).settings[0].readingBookmarks ?? {}).flat().length).toBe(1);
    await page.reload(); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader'); await page.locator('.japanese-paragraph').first().waitFor(); await revealControls(page);
    await page.getByRole('button', { name: 'Notebook', exact: true }).click();
    await expect(page.getByRole('dialog').locator('.reader-panel-row')).toHaveCount(2);
  } finally { await context.close(); }
});

test('a location near the end stays visible when changing writing direction and closing settings', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await page.getByRole('button', { name: 'Add Reading', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill('Writing direction anchors');
    const paragraphs = Array.from({ length: 12 }, (_, i) => `${'日本の学校で本を読みました。'.repeat(6)}${i === 11 ? '最後の目印です。' : ''}`);
    await page.getByRole('textbox', { name: 'Japanese text', exact: true }).fill(paragraphs.join('\n\n'));
    await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
    const text = page.locator('.japanese-paragraph'); await expect(text).toHaveCount(12);
    await revealControls(page);
    await page.getByRole('button', { name: 'Search document', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search this document' }).fill('最後の目印');
    await page.getByRole('dialog').locator('.reader-panel-row').click();
    await expect(text.last()).toBeInViewport();
    const lastId = await text.last().evaluate((element) => element.closest('[data-paragraph-id]').dataset.paragraphId);
    await expect.poll(async () => (await allSavedData(page)).readingPositions[0]?.paragraphId).toBe(lastId);
    for (const direction of ['Vertical', 'Horizontal']) {
      await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Reading settings' });
      await sheet.getByRole('tab', { name: 'Layout' }).click();
      await sheet.getByRole('button', { name: direction, exact: true }).click();
      await sheet.getByRole('button', { name: 'Close Reading settings' }).click();
      await expect(sheet).toHaveCount(0);
      await expect(text.last()).toBeInViewport();
      await expect(text).toHaveCount(12);
    }
    assert.equal((await allSavedData(page)).readingPositions[0].paragraphId, lastId);
    const setLayout = async (action) => {
      await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Reading settings' });
      await sheet.getByRole('tab', { name: 'Layout' }).click();
      await action(sheet);
      await sheet.getByRole('button', { name: 'Close Reading settings' }).click();
      await expect(sheet).toHaveCount(0);
    };
    await setLayout((sheet) => sheet.getByRole('switch', { name: 'Continuous Scrolling', exact: true }).uncheck());
    await expect(text.last()).toContainText('最後の目印');
    await expect(page.locator('.reader-page-controls')).toContainText(/Page \d+ of \d+/);
    await page.getByRole('button', { name: 'Previous page', exact: true }).click();
    await expect(text.last()).not.toContainText('最後の目印');
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(text.last()).toContainText('最後の目印');
    const pageStartId = await text.first().evaluate((element) => element.closest('[data-paragraph-id]').dataset.paragraphId);
    const pageStart = page.locator(`[data-paragraph-id="${pageStartId}"] .japanese-paragraph`);
    await setLayout((sheet) => sheet.getByRole('button', { name: 'Vertical', exact: true }).click());
    await expect(page.locator('.reader-page-controls')).toHaveCSS('flex-direction', 'row-reverse');
    await expect(pageStart).toBeInViewport();
    await setLayout((sheet) => sheet.getByRole('switch', { name: 'Continuous Scrolling', exact: true }).check());
    await expect(text).toHaveCount(12);
    await expect(pageStart).toBeInViewport();
  } finally { await context.close(); }
});

test('study settings configure selected-text actions and narration follows reported boundaries', async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(text) { this.text = text; } } });
      Object.defineProperty(window, 'speechSynthesis', { value: {
        getVoices: () => [{ lang: 'ja-JP', localService: true }],
        speak: (request) => { window.testSpeech = request; }, cancel() {}, pause() {}, resume() {},
      } });
    });
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor(); await navigate(page, 'Reader');
    await page.locator('.japanese-paragraph .reader-token').first().waitFor(); await revealControls(page);
    await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Reading settings' });
    await sheet.getByRole('tab', { name: 'More' }).click();
    await sheet.getByRole('switch', { name: 'Assistive Reader', exact: true }).check();
    await sheet.getByRole('switch', { name: 'Real-time Text Highlighting', exact: true }).check();
    await sheet.getByRole('button', { name: /^Highlight Menu/ }).click();
    await sheet.getByRole('switch', { name: 'Translate', exact: true }).uncheck();
    await sheet.getByRole('button', { name: 'Close Reading settings' }).click();
    await expect(sheet).toHaveCount(0);
    await page.locator('.reader-audio').getByRole('button', { name: 'Read aloud' }).click();
    assert.equal(await page.evaluate(() => window.testSpeech.lang), 'ja-JP');
    await expect(page.locator('.reading-narrated')).toHaveCount(0);
    await page.evaluate(() => window.testSpeech.onboundary({ charIndex: 1 }));
    await expect(page.locator('.reading-narrated').first()).toBeVisible();
    await page.locator('.reader-audio').getByRole('button', { name: 'Pause' }).click();
    await expect(page.locator('.reader-audio').getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.locator('.reader-audio').getByRole('button', { name: 'Stop' }).click();
    await expect(page.locator('.reading-narrated')).toHaveCount(0);
    await page.locator('.japanese-paragraph .reader-token').first().evaluate((element) => {
      const range = document.createRange(); range.selectNodeContents(element);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    const lookup = page.locator('.lookup-popover');
    await expect(lookup.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible();
    await expect(lookup.getByRole('button', { name: 'Translate', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

test('reading mode hides controls, reveals them on blank taps, and protects word lookup and pen tools', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader');
    await page.locator('.japanese-paragraph .reader-token').first().waitFor();
    await page.locator('main.screen').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    const nav = page.getByRole('navigation', { includeHidden: true });
    const topbar = page.locator('.reader-topbar');
    await expect(nav).toBeHidden(); await expect(topbar).toBeHidden();
    await expect(page.locator('.page-turn:visible, .assist-peek:visible, .reader-progress:visible')).toHaveCount(0);
    await expect(page.locator('.reader-controls-hint')).toBeVisible();
    const article = page.locator('.reader-article');
    const before = await article.boundingBox();
    await article.click({ position: { x: 4, y: 100 } });
    await expect(nav).toBeVisible(); await expect(topbar).toBeVisible();
    const after = await article.boundingBox();
    assert.ok(Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1 && Math.abs(before.width - after.width) < 1, 'controls overlay the page without moving the text');
    await expect(page.locator('.reader-controls-hint')).toHaveCount(0);
    await article.click({ position: { x: 4, y: 100 } });
    await expect(nav).toBeHidden(); await expect(topbar).toBeHidden();
    await page.locator('.japanese-paragraph .reader-token').first().click();
    await expect(page.locator('.lookup-popover')).toBeVisible();
    await expect(nav).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lookup-popover')).toHaveCount(0);
    await expect(nav).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(nav).toBeVisible();
    await page.getByRole('button', { name: 'More reader options', exact: true }).click();
    await page.getByRole('button', { name: 'Pen mode', exact: true }).click();
    await scrollReadingPage(page, context, 80);
    await expect(page.locator('.pen-toolbar')).toBeVisible();
    await expect(nav).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await scrollReadingPage(page, context, -80);
    await expect(nav).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(nav).toBeVisible();
    await navigate(page, 'Library'); await page.locator('.book-main').first().waitFor();
    await expect(nav).toBeVisible();
    await navigate(page, 'Reader'); await page.locator('.japanese-paragraph').first().waitFor();
    await expect(nav).toBeHidden();
    await expect(page.locator('.reader-controls-hint')).toHaveCount(0);
    await page.locator('main.screen').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    await page.screenshot({ path: 'test-results/' + engineName + '-reading-mode.png' });
  } finally { await context.close(); }
});

test('desktop reading mode centers the text and reveals navigation without moving it', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    await page.goto(base); await page.locator('.book-main').first().waitFor();
    await navigate(page, 'Reader'); await page.locator('.japanese-paragraph').first().waitFor();
    await page.locator('main.screen').evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
    await expect(page.locator('.reader-topbar')).toBeHidden();
    const article = page.locator('.reader-article');
    const before = await article.boundingBox();
    assert.ok(Math.abs(before.x - (1440 - before.width) / 2) < 1, 'no space reserved for the hidden sidebar');
    await article.click({ position: { x: 4, y: 100 } });
    await expect(page.getByRole('navigation')).toBeVisible();
    const after = await article.boundingBox();
    assert.ok(Math.abs(before.x - after.x) < 1 && Math.abs(before.width - after.width) < 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.reader-topbar')).toBeHidden();
  } finally { await context.close(); }
});
