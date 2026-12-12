// Opens the local client, waits for the world, and reports the shop price
// tables plus a screenshot. Uses CDP because the page CSP blocks eval.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';
const wait = Number(process.env.WORLD_WAIT_MS || 12000);
const shot = process.env.WORLD_SHOT || 'C:/Users/Tima/AppData/Local/Temp/shop-probe.png';

const browser = await launchBrowser(chrome, { allowedHosts: [] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Runtime.enable');
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await new Promise((resolve) => setTimeout(resolve, wait));
  const expression = `(() => {
    const heap = Module.HEAPU8;
    const f32 = new Float32Array(heap.buffer);
    const f64 = new Float64Array(heap.buffer);
    const premium = {};
    for (let type = 0; type < 14; ++type) premium[type] = f32[(0x573930 + type * 40) >> 2];
    const mult = [];
    for (let rarity = 0; rarity < 8; ++rarity) mult.push(f64[(0x6c770 + rarity * 8) >> 3]);
    const cache = Array.from(heap.subarray(0x5661224, 0x5661224 + 30));
    return JSON.stringify({ premium, mult, cache });
  })()`;
  const { result } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  console.log(result.value ?? result.description);
  await page.screenshot({ path: shot });
  console.log('screenshot:', shot);
} finally {
  await browser.close();
}
