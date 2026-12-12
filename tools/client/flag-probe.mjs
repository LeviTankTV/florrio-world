// Fills the profile flag area with 1s, opens the challenge panel and reports the
// fourth card colour, so a "supporter" flag can be found by narrowing. Test harness.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';
const shots = process.env.WORLD_SHOTS || 'C:/Users/Tima/AppData/Local/Temp/flag';
const lo = Number(process.env.WORLD_LO || 0x5661184);
const hi = Number(process.env.WORLD_HI || 0x5661340);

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
  const expr = `(() => {
    const heap = Module.HEAPU8;
    for (let i = ${lo}; i < ${hi}; i += 1) heap[i] = 1;
    return 'filled ${lo.toString(16)}..${hi.toString(16)}';
  })()`;
  const fill = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log(fill.result.value ?? fill.exceptionDetails?.text);
  await click(130, 22);
  await click(260, 101);
  await page.screenshot({ path: `${shots}/flag.png` });
  console.log('screenshot', `${shots}/flag.png`);
} finally {
  await browser.close();
}
