/**
 * Renders the PNG app icons from public/icon.svg with the browser that
 * Playwright installs. Run with `npm run icons` after changing the SVG.
 */

import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const svg = await readFile('public/icon.svg', 'utf8');
// For icons that the platform crops itself: no rounded corners, no rim.
const fullBleed = svg
  .replace(/(<rect id="bg"[^>]*?) rx="\d+"/, '$1')
  .replace(/<rect id="ring"[^>]*\/>/, '');

const icons = [
  { file: 'public/icons/icon-192.png', size: 192, source: svg },
  { file: 'public/icons/icon-512.png', size: 512, source: svg },
  { file: 'public/icons/maskable-512.png', size: 512, source: fullBleed },
  { file: 'public/icons/apple-touch-icon.png', size: 180, source: fullBleed },
];

const browser = await chromium.launch();
for (const { file, size, source } of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`,
  );
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
  console.log(`${file} (${size}x${size})`);
}
await browser.close();
