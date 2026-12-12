// Opens the challenge panel and dumps the memory around the card colour
// constants, so the fourth card's dim state can be found. Test harness only.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';

const browser = await launchBrowser(chrome, { allowedHosts: [] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await new Promise((resolve) => setTimeout(resolve, 10000));
  const click = async (x, y) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await new Promise((resolve) => setTimeout(resolve, 150));
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
  };
  await click(640, 313);
  await click(697, 371);
  await click(130, 22);
  await click(260, 101);
  const expression = `(() => {
    const heap = Module.HEAPU8;
    const f32 = new Float32Array(heap.buffer);
    const out = [];
    const needle = [0x66, 0xc2, 0x58, 0xff];
    outer: for (let i = 0; i + 4 <= heap.length; i += 1) {
      for (let j = 0; j < 4; j += 1) if (heap[i + j] !== needle[j]) continue outer;
      const hex = [];
      for (let k = i - 24; k < i + 12; k += 1) hex.push(heap[k].toString(16).padStart(2, '0'));
      out.push('0x' + i.toString(16) + ' ' + hex.join(' '));
      if (out.length > 6) break;
    }
    return out.join('\\n');
  })()`;
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
  });
  console.log(result.value ?? exceptionDetails?.text);
} finally {
  await browser.close();
}
