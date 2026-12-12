// Compares the daily shop prices from the host with the values the client has
// in its price table. Read-only; uses CDP because the page CSP blocks eval.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';
const offers = (await (await fetch(`${origin}/world/admin/shop`)).json()).offers;
const browser = await launchBrowser(chrome, { allowedHosts: [] });
try {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const types = offers.filter((offer) => offer.type > 0).map((offer) => offer.type);
  const expression = `(() => {
    const f32 = new Float32Array(Module.HEAPU8.buffer);
    return JSON.stringify(Object.fromEntries([${types.join(',')}].map(
      (type) => [type, Math.trunc(f32[(0x573930 + type * 40) >> 2])])));
  })()`;
  const { result } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  const memory = JSON.parse(result.value);
  // The client applies the discount with integer math; undo it the same way.
  const drawn = (base, level) =>
    level === 1 ? Math.trunc((base * 9) / 10) : level === 2 ? Math.trunc((base * 4) / 5) : level === 3 ? base >> 1 : base;
  let mismatches = 0;
  for (const offer of offers) {
    if (!offer.type) continue;
    if (drawn(memory[offer.type], offer.discount) !== offer.price) {
      ++mismatches;
      console.log('mismatch', offer, 'memory', memory[offer.type], 'drawn', drawn(memory[offer.type], offer.discount));
    }
  }
  console.log(`offers=${offers.length} checked=${types.length} mismatches=${mismatches}`);
} finally {
  await browser.close();
}
