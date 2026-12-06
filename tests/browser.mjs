import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { questions, questionById } from '../assets/js/catalog.js';
import { ARCHIVE_KEY, ERRORS_KEY, LEGACY_ERRORS_KEY, RECALL_KEY } from '../assets/js/progress.js';
import { DAY } from '../assets/js/review.js';
import { archiveIds } from '../data/revision.js';
import { serve } from './server.mjs';

const require = process.env.VVE_QA_PACKAGE_DIR
  ? createRequire(join(resolve(process.env.VVE_QA_PACKAGE_DIR), 'package.json'))
  : createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const executablePath = process.env.VVE_BROWSER;
const evidence = process.env.VVE_EVIDENCE;
const itemSelector = (id) => '#' + id + '-content [data-item-id]';

async function open(page, url) {
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') issues.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) issues.push(response.status() + ' ' + response.url()); });
  await page.goto(url);
  await page.locator('#notes-content article').first().waitFor();
  return issues;
}

async function tab(page, id) {
  await page.locator('#tab-' + id).click();
  assert.equal(await page.locator('#tab-' + id).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#' + id).isVisible(), true);
}

async function choose(picker, value) {
  await picker.locator('.chapter-picker-trigger').click();
  await picker.locator('[role="option"][data-id="' + (value || 'all') + '"]').click();
}

async function setOrder(page, id, order) {
  const button = page.locator('#' + id + ' [data-order]');
  if ((await button.innerText()).includes('случайно') !== (order === 'random')) await button.click();
}

async function orderAndExam(page, id, order = 'sequential', exam = '1') {
  await setOrder(page, id, order);
  await choose(page.locator('#' + id + ' [data-exam]'), exam);
}

async function selection(page, panel, answer) {
  await page.locator('#' + panel + '-content .option')
    .filter({ has: page.getByText(answer, { exact: true }) }).click();
}

async function screenshot(page, file) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: join(evidence, file), animations: 'disabled' });
}

async function checkReviewTheory(page, panelId) {
  const panel = page.locator('#' + panelId + '-content');
  const toggle = panel.getByRole('button', { name: 'Связанная теория', exact: true });
  const card = panel.locator('.related-theory');
  const sources = card.locator('details.sources');
  assert.equal(await panel.locator('details.sources').count(), 1);
  assert.equal(await panel.locator('.feedback').count(), 0);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await card.isVisible(), false);
  const geometry = await toggle.evaluate((node) => {
    const styles = getComputedStyle(node);
    return [node.getBoundingClientRect().width, node.parentElement.getBoundingClientRect().width,
      styles.display, styles.minHeight, styles.borderRadius];
  });
  assert.deepEqual(geometry, [geometry[1], geometry[1], 'flex', '48px', '12px']);
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await card.isVisible(), true);
  assert.equal(await sources.getAttribute('open'), null);
  assert.equal(await card.getAttribute('id'), await toggle.getAttribute('aria-controls'));
  await sources.locator('summary').click();
  const links = await sources.locator('a').evaluateAll((nodes) => nodes.map((node) => node.href));
  assert.ok(links.length);
  assert.equal(new Set(links).size, links.length);
  await toggle.click();
  assert.equal(await card.isVisible(), false);
  await toggle.click();
}

const state = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), ERRORS_KEY);
const itemId = (page, panel) => page.locator(itemSelector(panel)).first().getAttribute('data-item-id');

test('разметка HTML, стили CSS и относительные точки входа', async () => {
  const { HtmlValidate } = require('html-validate');
  const { parse, walk } = require('css-tree');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const markup = await new HtmlValidate({
    extends: ['html-validate:recommended'],
    rules: { 'no-inline-style': 'error' }
  }).validateString(html);
  assert.ok(markup.valid, JSON.stringify(markup.results[0]?.messages, null, 2));
  const errors = [];
  const css = await readFile(new URL('../assets/css/trainer.css', import.meta.url), 'utf8');
  const sheet = parse(css, { parseCustomProperty: true, onParseError: (error) => errors.push(error.message) });
  walk(sheet, { visit: 'Raw', enter: ({ value }) => errors.push(value) });
  assert.deepEqual(errors, []);
  const targets = [...html.matchAll(/\b(?:src|href)="(\.\/[^"]+)"/g)].map((match) => match[1]);
  assert.equal(targets.length, 11);
  for (const target of targets) await readFile(new URL(target, new URL('../', import.meta.url)));
});

test('тренажёр в браузере', async (t) => {
  const server = await serve();
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath });
  t.after(async () => browser.close());
  const engine = browser.version();
  const name = executablePath?.toLowerCase().includes('msedge') ? 'edge' : 'chrome';
  t.diagnostic(name + ' ' + engine + ', headless, ' + process.platform);
  const context = (options = {}) => browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });

  await t.test('иконки и веб-манифест в корне и подкаталоге', async () => {
    const profile = await context();
    try {
      const page = await profile.newPage();
      for (const prefix of ['/', '/vve-trainer/']) {
        const issues = await open(page, server.address + prefix);
        const entries = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')
          .evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.href]));
        assert.deepEqual(entries.map(([relative]) => relative),
          ['./favicon.ico', './assets/icons/atom.svg', './assets/icons/apple-touch-icon.png', './manifest.webmanifest']);
        for (const [, url] of entries) {
          assert.ok(url.startsWith(server.address + prefix));
          assert.equal((await page.request.get(url)).status(), 200);
        }
        const manifestUrl = entries.at(-1)[1];
        const manifestResponse = await page.request.get(manifestUrl);
        assert.match(manifestResponse.headers()['content-type'], /^application\/manifest\+json/);
        const manifest = await manifestResponse.json();
        assert.equal(new URL(manifest.start_url, manifestUrl).href, server.address + prefix);
        assert.equal(new URL(manifest.scope, manifestUrl).href, server.address + prefix);
        const images = [[entries[2][1], 180], ...manifest.icons.map((icon) =>
          [new URL(icon.src, manifestUrl).href, Number(icon.sizes.split('x')[0])])];
        assert.deepEqual(images.map(([, size]) => size), [180, 192, 512]);
        for (const [url, size] of images) {
          const result = await page.request.get(url);
          assert.equal(result.status(), 200);
          assert.match(result.headers()['content-type'], /^image\/png/);
          const bytes = await result.body();
          assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [size, size]);
        }
        const ico = await (await page.request.get(entries[0][1])).body();
        assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3]);
        for (const [index, size] of [16, 32, 48].entries()) {
          const entry = 6 + 16 * index;
          assert.deepEqual([ico[entry], ico[entry + 1]], [size, size]);
          const png = ico.readUInt32LE(entry + 12);
          assert.deepEqual([ico.readUInt32BE(png + 16), ico.readUInt32BE(png + 20)], [size, size]);
        }
        assert.deepEqual(issues, []);
      }
    } finally {
      await profile.close();
    }
  });

  await t.test('ссылка на каталог, компактный подвал и центрирование заголовка', async () => {
    const profile = await context();
    try {
      const page = await profile.newPage();
      const issues = await open(page, server.address + '/vve-trainer/');
      const link = page.getByRole('link', { name: '← Все тренажёры', exact: true });
      assert.equal(await link.getAttribute('href'), 'https://violenceful.github.io/MathLab/');
      assert.equal(await page.locator('#authors, #authors-dialog').count(), 0);
      assert.equal(await page.locator('footer').innerText(), 'Введение в естествознание · v2.0.0');
      assert.deepEqual(await page.locator('footer').evaluate((node) => {
        const css = getComputedStyle(node);
        return [css.fontSize, css.textAlign, css.fontWeight,
          css.color === getComputedStyle(document.getElementById('notes-status')).color];
      }), ['14px', 'center', '400', true]);
      assert.equal(await page.locator('.mathlab-backbar').innerText(), '← Все тренажёры');
      for (const width of [320, 390, 470, 471, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const [header, title, catalog, theme] = await Promise.all(
          ['.hdr', 'h1', '.mathlab-home-link', '#theme'].map((selector) => page.locator(selector).boundingBox()));
        assert.ok(Math.abs((header.x + header.width / 2) - (title.x + title.width / 2)) <= 1, String(width));
        assert.ok(catalog.height === 40 && catalog.y + catalog.height < header.y, String(width));
        assert.ok(title.x + title.width <= theme.x, String(width));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      }
      await link.focus();
      assert.equal(await link.evaluate((node) => node === document.activeElement), true);
      await page.route('https://violenceful.github.io/MathLab/', (route) => route.fulfill({ body: 'MathLab' }));
      await Promise.all([page.waitForURL('https://violenceful.github.io/MathLab/'), page.keyboard.press('Enter')]);
      assert.deepEqual(issues, []);
      if (evidence) {
        await open(page, server.address + '/');
        await tab(page, 'errors');
        await screenshot(page, name + '-header-footer-1440-light.png');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('#theme').click();
        await screenshot(page, name + '-header-footer-390-dark.png');
      }
    } finally {
      await profile.close();
    }
  });

  for (const [width, height] of [[320, 740], [390, 844], [550, 844], [1440, 900]]) {
    await t.test(width + '×' + height + ', корень и подкаталог, обе темы, четыре вкладки', async () => {
      const profile = await context({ viewport: { width, height }, colorScheme: 'light', hasTouch: width < 500 });
      try {
        const page = await profile.newPage();
        const path = width === 1440 ? '/' : '/vve-trainer/';
        const issues = await open(page, server.address + path);
        assert.equal(await page.locator('h1').innerText(), 'Введение в естествознание');
        const initialTop = await page.locator('.tabs').evaluate((node) => node.getBoundingClientRect().top);
        for (const theme of ['light', 'dark']) {
          if (theme === 'dark') await page.locator('#theme').click();
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          assert.equal(await page.locator('html').evaluate((node) => getComputedStyle(node).getPropertyValue('--acc').trim()),
            theme === 'light' ? '#0b6f7a' : '#4fc3cf');
          for (const id of ['notes', 'recall', 'test', 'errors']) {
            await tab(page, id);
            assert.equal(await page.locator('.tabs').evaluate((node) => node.getBoundingClientRect().top), initialTop);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
            assert.equal(await page.evaluate(() => [...document.querySelectorAll('button:not([hidden]),input,select')]
              .filter((node) => node.getClientRects().length)
              .every((node) => node.getBoundingClientRect().width <= document.documentElement.clientWidth)), true);
          }
          if ((width === 320 && theme === 'light') || (width === 1440 && theme === 'light')) {
            await tab(page, 'notes');
            await screenshot(page, name + '-notes-' + width + '-light.png');
          }
          if (width === 390 && theme === 'dark') {
            await tab(page, 'test');
            await orderAndExam(page, 'test');
            await screenshot(page, name + '-test-390-dark.png');
          }
        }
        await page.reload();
        await page.locator('#notes-content article').first().waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
        assert.deepEqual(issues, []);
      } finally {
        await profile.close();
      }
    });
  }

  await t.test('конспект, связанные фильтры, поиск, исходный текст и ссылки', async () => {
    const profile = await context();
    try {
      const page = await profile.newPage();
      const issues = await open(page, server.address + '/vve-trainer/');
      assert.equal(await page.locator('#notes-content article').count(), 28);
      const duplicated = await page.evaluate(() => {
        const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
        return ids.filter((id, index) => ids.indexOf(id) !== index);
      });
      assert.deepEqual(duplicated, []);
      const approved = await import('../data/theory.js');
      const models = approved.sections.flatMap((section) => section.items);
      for (const card of models) {
        const expected = await page.evaluate((html) => {
          const part = document.createElement('template');
          part.innerHTML = html;
          return part.content.textContent;
        }, card.html);
        assert.equal(await page.locator('#notes-content [data-item-id="' + card.id + '"] .theory').textContent(), expected, card.id);
      }
      const section = page.locator('#notes [data-section]');
      const exam = page.locator('#notes [data-exam]');
      await choose(exam, '28');
      await choose(section, 'Картина мира');
      assert.equal(await exam.locator('[aria-selected="true"]').getAttribute('data-id'), 'all');
      const exams = await exam.locator('[role=option]').evaluateAll((options) => options.map((option) => option.dataset.id));
      assert.deepEqual(exams, ['all', '1', '2']);
      await choose(section, '');
      await page.locator('#notes-search').fill('нитрификации');
      assert.equal(await page.locator('#notes-content article').count(), 1);
      assert.equal(await page.locator('#notes-content article').getAttribute('data-item-id'), 'v14');
      assert.ok(await page.locator('#notes-content mark').count());
      assert.equal(await page.locator('#notes-content .equation').count(), 1);
      await page.locator('#notes-content').getByText('Научные источники', { exact: true }).click();
      assert.ok((await page.locator('#notes article details[open] a').count()) >= 1);
      assert.ok((await page.locator('#notes article details[open] a').first().getAttribute('href')).startsWith('https://'));
      await screenshot(page, name + '-sources-1440-light.png');
      await page.locator('#notes-search').fill('[пусто?');
      assert.equal(await page.locator('#notes-content article').count(), 0);
      await page.locator('#notes-search').fill('');
      assert.equal(await page.locator('#notes-content article').count(), 28);
      assert.deepEqual(issues, []);
    } finally {
      await profile.close();
    }
  });

  await t.test('тест, смена выбора и вкладки, проверка, пропуск, итог и повторение', async () => {
    const profile = await context();
    try {
      const page = await profile.newPage();
      const issues = await open(page, server.address + '/');
      await tab(page, 'test');
      await choose(page.locator('#test [data-section]'), 'Картина мира');
      assert.equal(await page.locator('#test [data-exam] [role=option]').count(), 3);
      await orderAndExam(page, 'test');
      const first = questionById.get(await itemId(page, 'test'));
      assert.equal(first.id, 'vve_01_01');
      assert.equal(await page.getByRole('button', { name: 'Проверить ответ', exact: true }).isEnabled(), false);
      const key = first.options.find((option) => option.value === first.correct);
      const alternative = first.options.find((option) => option.value !== first.correct);
      await selection(page, 'test', alternative.text);
      await tab(page, 'notes');
      await tab(page, 'test');
      assert.equal(await page.locator('#test-content .option[aria-pressed=true]').count(), 1);
      assert.deepEqual((await state(page)).errors.test, {});
      await selection(page, 'test', key.text);
      await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
      await page.locator('#test-content .option.ok.selected').waitFor();
      assert.equal(await page.locator('#test-content .option:disabled').count(), 4);
      assert.equal(await page.locator('#test-content .option-note').count(), 4);
      assert.deepEqual((await state(page)).errors.test, {});
      await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();

      const second = questionById.get(await itemId(page, 'test'));
      assert.equal(second.id, 'vve_01_02');
      await selection(page, 'test', second.options.find((option) => option.value !== second.correct).text);
      assert.deepEqual((await state(page)).errors.test, {});
      await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
      await page.locator('#test-content .option.bad.selected').waitFor();
      await checkReviewTheory(page, 'test');
      await screenshot(page, name + '-linked-theory-1440-light.png');
      await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
      assert.equal((await state(page)).errors.test[second.id].wrong, 1);
      assert.equal(await page.locator('#error-count').innerText(), '1');
      assert.equal(await itemId(page, 'test'), 'vve_01_03');

      const third = questionById.get(await itemId(page, 'test'));
      await selection(page, 'test', third.options[0].text);
      for (let count = 0; count < 8; count++) await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
      await page.getByRole('heading', { name: 'Итоги теста' }).waitFor();
      assert.deepEqual((await page.locator('.stat-list dd').allTextContents()).map((value) => value.replace(/\s/gu, ' ')),
        ['1', '1', '8', '10 % (1 из 10)']);
      assert.deepEqual(Object.keys((await state(page)).errors.test), [second.id]);
      await screenshot(page, name + '-test-result-1440-light.png');
      await page.getByRole('button', { name: 'Повторить ошибки этой сессии' }).click();
      assert.equal(await itemId(page, 'test'), second.id);
      await selection(page, 'test', second.options.find((option) => option.value === second.correct).text);
      await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
      await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
      assert.equal(await page.getByRole('heading', { name: 'Итоги повторения ошибок' }).count(), 1);
      assert.equal((await state(page)).errors.test[second.id].box, 0);
      await page.getByRole('button', { name: 'Перезапустить тест', exact: true }).click();
      assert.equal(await itemId(page, 'test'), first.id);

      const layouts = new Set();
      const firstItems = new Set();
      for (let attempt = 0; attempt < 8; attempt++) {
        await page.getByRole('button', { name: 'Перезапустить тест', exact: true }).click();
        layouts.add((await page.locator('#test-content .option span:nth-child(2)').allTextContents()).join('|'));
      }
      await setOrder(page, 'test', 'random');
      for (let attempt = 0; attempt < 8; attempt++) {
        await page.getByRole('button', { name: 'Перезапустить тест', exact: true }).click();
        firstItems.add(await itemId(page, 'test'));
      }
      assert.ok(layouts.size > 1);
      assert.ok(firstItems.size > 1);
      assert.ok([...firstItems].every((id) => questions.some((question) => question.id === id && question.card.exam === 1)));
      assert.deepEqual(issues, []);
    } finally {
      await profile.close();
    }
  });

  await t.test('контрольные задания Work по темам 14, 16 и 19', async () => {
    const profile = await context();
    try {
      const page = await profile.newPage();
      const issues = await open(page, server.address + '/vve-trainer/');
      await tab(page, 'test');
      const checked = [
        ['vve_14_03', 'D', '2NH₄⁺ + 3O₂ → 2NO₂⁻ + 4H⁺ + 2H₂O.'],
        ['vve_16_05', 'A', '2H₂O → O₂ + 4H⁺ + 4e⁻.'],
        ['vve_16_08', 'C', 'Вода широко доступна'],
        ['vve_19_10', 'C', 'Есть частичные подтверждения']
      ];
      for (const [id, letter, expected] of checked) {
        const question = questionById.get(id);
        const key = question.options.find((option) => option.value === letter);
        assert.equal(question.correct, letter);
        await orderAndExam(page, 'test', 'sequential', String(question.card.exam));
        await page.locator('#test-restart').click();
        const position = Number(id.split('_').at(-1));
        for (let count = 1; count < position; count++) {
          await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
        }
        assert.equal(await itemId(page, 'test'), id);
        await selection(page, 'test', key.text);
        await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
        assert.ok((await page.locator('#test-content .option.correct').innerText()).includes(expected), id);
      }
      assert.deepEqual((await state(page)).errors.test, {});
      assert.deepEqual(issues, []);
    } finally {
      await profile.close();
    }
  });

  await t.test('список ошибок и порядок повторения в обеих темах', async () => {
    const ids = ['vve_01_01', 'vve_14_01', 'vve_20_01'];
    for (const [theme, order, expected] of [['light', 'sequential', ids], ['dark', 'random', [ids[1], ids[2], ids[0]]]]) {
      const profile = await context({ colorScheme: theme });
      try {
        const page = await profile.newPage();
        await page.addInitScript(({ key, ids }) => {
          Math.random = () => 0;
          localStorage.setItem(key, JSON.stringify({
            test: Object.fromEntries([...ids].reverse().map((id) => [id, { wrong: 1 }])), recall: {}
          }));
        }, { key: LEGACY_ERRORS_KEY, ids });
        const issues = await open(page, server.address + '/');
        await tab(page, 'test');
        const geometry = (id) => page.locator('#' + id + ' [data-order]').evaluate((node) => {
          const css = getComputedStyle(node);
          return [css.fontSize, css.height, css.borderRadius, css.backgroundColor, css.color];
        });
        const reference = await geometry('test');
        await tab(page, 'errors');
        assert.deepEqual(await geometry('errors'), reference);
        assert.equal(await page.locator('#error-mode').count(), 0);
        assert.equal(await page.locator('#error-content .error-row').count(), 3);
        await setOrder(page, 'errors', order);
        assert.equal(await page.locator('#error-content .error-row').count(), 3);
        await page.getByRole('button', { name: 'Повторить сейчас (3)', exact: true }).click();
        for (const id of expected) {
          assert.equal(await itemId(page, 'error'), id);
          const question = questionById.get(id);
          await selection(page, 'error', question.options.find((option) => option.value === question.correct).text);
          await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
          await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
        }
        assert.equal(await page.locator('#error-content .error-row').count(), 3);
        await page.getByRole('button', { name: 'Повторить сейчас (0)', exact: true }).waitFor();
        assert.deepEqual(issues, []);
      } finally {
        await profile.close();
      }
    }
  });

  await t.test('старый прогресс, формулировки, сроки в списке и цикл 1/3/7', async () => {
    const profile = await context({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      const page = await profile.newPage();
      const archivedId = archiveIds[0];
      const retainedId = 'vve_14_01';
      const clock = new Date();
      await page.clock.install({ time: clock });
      await page.addInitScript(({ legacy, recall, archivedId, retainedId }) => {
        if (localStorage.getItem('theme')) return;
        localStorage.setItem('theme', 'dark');
        localStorage.setItem(recall, JSON.stringify({ known: { v07: true } }));
        localStorage.setItem(legacy, JSON.stringify({
          test: { [archivedId]: { wrong: 8 }, [retainedId]: { wrong: 3 } }, recall: { v07: { missed: 2 } }
        }));
      }, { legacy: LEGACY_ERRORS_KEY, recall: RECALL_KEY, archivedId, retainedId });
      const issues = await open(page, server.address + '/vve-trainer/');
      const archive = await page.evaluate((key) => localStorage.getItem(key), ARCHIVE_KEY);
      assert.deepEqual(JSON.parse(archive).test, { [archivedId]: { wrong: 8 } });
      assert.deepEqual(Object.keys((await state(page)).errors.test), [retainedId]);
      assert.equal(await page.locator('#error-count').innerText(), '2');
      await tab(page, 'recall');
      await choose(page.locator('#recall [data-section]'), 'Картина мира');
      assert.equal(await page.locator('#recall [data-exam] [role=option]').count(), 3);
      await choose(page.locator('#recall [data-section]'), '');
      await orderAndExam(page, 'recall', 'sequential', '');
      assert.equal(await itemId(page, 'recall'), 'v01');
      await page.locator('#recall-content textarea').fill('Мой письменный ответ');
      await tab(page, 'notes');
      await tab(page, 'recall');
      assert.equal(await page.locator('#recall-content textarea').inputValue(), 'Мой письменный ответ');
      await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
      assert.equal(await itemId(page, 'recall'), 'v02');
      assert.deepEqual(Object.keys((await state(page)).errors.recall), ['v07']);
      await page.getByRole('button', { name: 'Проверка', exact: true }).click();
      await page.getByRole('button', { name: 'Не знал', exact: true }).click();
      await page.locator('#recall-content [data-item-id="v03"]').waitFor();
      assert.equal((await state(page)).errors.recall.v02.wrong, 1);
      await page.getByRole('button', { name: 'Проверка', exact: true }).click();
      await page.getByRole('button', { name: 'Знал', exact: true }).click();
      await page.locator('#recall-content [data-item-id="v04"]').waitFor();
      await page.getByRole('button', { name: 'Повторить изученные' }).click();
      assert.equal(await itemId(page, 'recall'), 'v03');
      await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
      assert.equal(await itemId(page, 'recall'), 'v07');
      await setOrder(page, 'recall', 'random');
      assert.ok(['v03', 'v07'].includes(await itemId(page, 'recall')));
      await tab(page, 'errors');
      await choose(page.locator('#errors [data-section]'), 'Картина мира');
      assert.equal(await page.locator('#errors [data-exam] [role=option]').count(), 3);
      await choose(page.locator('#errors [data-section]'), '');
      await choose(page.locator('#error-type'), 'recall');
      assert.equal(await page.locator('#error-content .error-row').count(), 2);
      await choose(page.locator('#errors [data-exam]'), '7');
      assert.equal(await page.locator('#error-content .error-row').count(), 1);
      await page.getByRole('button', { name: 'Повторить', exact: true }).click();
      await page.getByRole('button', { name: 'Проверка', exact: true }).click();
      await page.getByRole('button', { name: 'Знал', exact: true }).click();
      await page.locator('#error-content').getByRole('button', { name: 'Дальше', exact: true }).waitFor();
      assert.equal(await page.locator('#error-content .feedback').count(), 0);
      assert.equal((await state(page)).errors.recall.v07.box, 1);
      await page.getByRole('button', { name: 'Дальше', exact: true }).click();
      await choose(page.locator('#errors [data-exam]'), '14');
      await choose(page.locator('#error-type'), 'test');
      const question = questionById.get(retainedId);
      for (const [index, days] of [1, 3, 7, 0].entries()) {
        await page.getByRole('button', { name: 'Повторить сейчас (1)', exact: true }).click();
        assert.equal(await itemId(page, 'error'), retainedId);
        await selection(page, 'error', question.options.find((option) => option.value === question.correct).text);
        assert.equal((await state(page)).errors.test[retainedId].box, index);
        await page.getByRole('button', { name: 'Проверить ответ', exact: true }).click();
        if (index === 0) {
          await checkReviewTheory(page, 'error');
          await screenshot(page, name + '-linked-theory-390-dark.png');
        }
        await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
        const current = (await state(page)).errors.test[retainedId];
        if (days) {
          assert.equal(current.box, index + 1);
          assert.equal(await page.getByRole('button', { name: 'Повторить сейчас (0)', exact: true }).isEnabled(), false);
          assert.match(await page.locator('#error-content .mrow-s').innerText(), /^Через /);
          if (index === 0) {
            await screenshot(page, name + '-interval-390-dark.png');
            await page.reload();
            await page.locator('#notes-content article').first().waitFor();
            await tab(page, 'errors');
            await choose(page.locator('#errors [data-exam]'), '14');
            await choose(page.locator('#error-type'), 'test');
            assert.equal((await state(page)).errors.test[retainedId].due, current.due);
          }
          await page.clock.fastForward(days * DAY + 1000);
        } else {
          assert.equal(current, undefined);
        }
      }
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), ARCHIVE_KEY), archive);
      assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).known, RECALL_KEY), { v03: true, v07: true });
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      assert.deepEqual(issues, []);
    } finally {
      await profile.close();
    }
  });
});
