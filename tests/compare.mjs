import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve } from './server.mjs';

const { VVE_QA_PACKAGE_DIR, VVE_BROWSER, VVE_REFERENCE, VVE_EVIDENCE } = process.env;
if (!VVE_REFERENCE || !VVE_EVIDENCE) throw new Error('Укажите VVE_REFERENCE и VVE_EVIDENCE.');
const require = VVE_QA_PACKAGE_DIR
  ? createRequire(join(resolve(VVE_QA_PACKAGE_DIR), 'package.json'))
  : createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const server = await serve();
const browser = await chromium.launch({ executablePath: VVE_BROWSER });
const shots = [];
const stage = ['notes', 'recall', 'test', 'errors'];
const metrics = {
  '.app': ['width', 'maxWidth', 'paddingLeft', 'paddingRight', 'paddingTop'],
  '.hdr': ['width', 'height', 'marginBottom'],
  '.hdr h1': ['fontSize', 'fontFamily', 'lineHeight'],
  '.mathlab-home-link': ['height', 'borderRadius', 'fontSize', 'paddingLeft'],
  '#theme': ['height', 'width', 'borderRadius', 'fontSize'],
  '.tabs': ['width', 'height', 'paddingLeft', 'gap', 'borderRadius'],
  '.chapter-picker-trigger': ['width', 'height', 'borderRadius', 'fontSize', 'paddingLeft']
};
const css = (panel, selector, properties) => panel.locator(selector).first().evaluate((node, names) => {
  const styles = getComputedStyle(node);
  return Object.fromEntries(names.map((name) => [name, styles[name]]));
}, properties);

try {
  await mkdir(VVE_EVIDENCE, { recursive: true });
  for (const width of [320, 390, 550, 1440]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
      try {
        const algebra = await context.newPage();
        const science = await context.newPage();
        await context.route('http://reference.local/**', async (route) => {
          const rel = new URL(route.request().url()).pathname;
          if (!/^\/(?:assets\/[-\w./]+|trainers\/algebra\/index\.html)$/.test(rel) || rel.includes('..')) {
            await route.abort();
            return;
          }
          await route.fulfill({ path: join(VVE_REFERENCE, rel.slice(1)) });
        });
        const algebraUrl = 'http://reference.local/trainers/algebra/index.html';
        await algebra.goto(algebraUrl);
        await algebra.locator('#reference .card').first().waitFor();
        await algebra.evaluate((value) => {
          localStorage.setItem('mathlab-theme-v1', value);
          const id = Object.keys(CARDS_BY_ID)[0];
          localStorage.setItem('higher-algebra-mistakes-v1',
            JSON.stringify({ items: { ['c:' + id]: { due: 0, box: 0, wrong: 1 } } }));
        }, theme);
        await algebra.reload();
        await science.addInitScript((value) => {
          if (!localStorage.getItem('theme')) {
            localStorage.setItem('theme', value);
            localStorage.setItem('est-errors-v1', JSON.stringify({ recall: { v01: { missed: 1 } }, test: {} }));
          }
        }, theme);
        await science.goto(server.address + '/vve-trainer/');
        await science.locator('#notes-content .card').first().waitFor();

        for (const mode of stage) {
          const algebraId = mode === 'notes' ? 'ref' : mode;
          await algebra.locator('#tab-' + algebraId).click();
          await science.locator('#tab-' + mode).click();
          const panelA = algebra.locator('[role="tabpanel"]:visible');
          const panelS = science.locator('[role="tabpanel"]:visible');
          const compared = {};
          for (const [selector, properties] of Object.entries(metrics)) {
            const modeComponent = selector === '.chapter-picker-trigger';
            const a = await css(modeComponent ? panelA : algebra, selector, properties);
            const s = await css(modeComponent ? panelS : science, selector, properties);
            assert.deepEqual(s, a, [width, theme, mode, selector].join(' '));
            compared[selector] = s;
          }
          const components = mode === 'notes' ? ['.card', '.card-t', '.card-b']
            : mode === 'test' ? ['.q', '.opt', '.order-chip', '.summary', '.btn']
              : mode === 'recall' ? ['.q', 'textarea', '.order-chip', '.summary', '.btn']
                : ['.summary', '.btn'];
          for (const selector of components) {
            const properties = ['fontFamily', 'fontSize', 'borderRadius', 'paddingTop', 'paddingLeft'];
            const a = await css(panelA, selector + ':visible', properties);
            const s = await css(panelS, selector + ':visible', properties);
            assert.deepEqual(s, a, [width, theme, mode, selector].join(' '));
            compared[selector] = s;
          }
          for (const [page, slug] of [[algebra, 'algebra'], [science, 'science']]) {
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            await page.screenshot({ path: join(VVE_EVIDENCE, width + '-' + theme + '-' + mode + '-' + slug + '.png'),
              animations: 'disabled' });
          }
          shots.push({ width, theme, mode, compared });
        }
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(VVE_EVIDENCE, 'geometry.json'), JSON.stringify(shots, null, 2));
  console.log(browser.version(), shots.length + ' пар сравнения');
} finally {
  await browser.close();
  server.close();
}
