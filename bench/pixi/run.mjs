// node bench/pixi/run.mjs [seconds]   (after: npx vite build bench/pixi --configLoader runner -c bench/pixi/vite.config.ts)
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const root = join(import.meta.dirname, '../../dist/bench-pixi');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try {
    const body = await readFile(join(root, path === '/' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? types['.html'] }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const port = server.address().port;

const seconds = Number(process.argv[2] ?? 10);
const variants = (process.env.VARIANTS ?? 'canvas,lite,pixi').split(',');
const rates = (process.env.RATES ?? '1,4,6,12').split(',').map(Number);
const skies = (process.env.SKIES ?? 'storm-front').split(',');
const n = process.env.N ?? 4;
const browser = await chromium.launch({ args: (process.env.CHROME_ARGS ?? '--enable-unsafe-swiftshader').split(' ').filter(Boolean), channel: process.env.CHANNEL, executablePath: process.env.CHROME });
const rows = [];
for (const sky of skies) for (const variant of variants) for (const rate of rates) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  const cdp = await page.context().newCDPSession(page);
  const [r, scale] = variant.split('@');
  await page.goto(`http://localhost:${port}/?r=${r}&n=${n}&sky=${sky}${scale ? `&scale=${scale}` : ''}`);
  await page.waitForFunction(() => window.bench?.ready);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.waitForTimeout(3000);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  await page.evaluate(() => window.bench.reset());
  const m0 = await metrics();
  const t0 = Date.now();
  await page.waitForTimeout(seconds * 1000);
  const b = await page.evaluate(() => {
    const g = [...window.bench.gaps].sort((a, b) => a - b);
    return { frames: window.bench.frames, jsMs: window.bench.jsMs, p95: g[Math.floor(g.length * 0.95)] };
  });
  const m1 = await metrics();
  const took = (Date.now() - t0) / 1000;
  const per = (k) => +(((m1[k] - m0[k]) * 1000) / b.frames).toFixed(2);
  if (rate === 1 && process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${sky}-${variant}.png`) });
  const row = { sky, variant, rate: `${rate}x`, fps: +(b.frames / took).toFixed(1), mainMs: per('TaskDuration'), scriptMs: per('ScriptDuration'), busy: `${Math.round(((m1.TaskDuration - m0.TaskDuration) / took) * 100)}%`, p95FrameMs: +b.p95.toFixed(1) };
  rows.push(row);
  console.log(JSON.stringify(row));
  await page.close();
}
if (process.env.GL) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${port}/?r=pixi`);
  console.log(await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); }));
}
await browser.close();
server.close();
console.table(rows);
