// Clicks with a preceding mouse move, so the local client receives the pointer
// position before the press. Test harness only.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';
const shots = process.env.WORLD_SHOTS || 'C:/Users/Tima/AppData/Local/Temp/move';
const points = (process.env.WORLD_POINTS || '640,313;697,371').split(';');

const browser = await launchBrowser(chrome, { allowedHosts: [] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await new Promise((resolve) => setTimeout(resolve, 10000));
  let index = 0;
  for (const point of points) {
    const [x, y] = point.split(',').map(Number);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await new Promise((resolve) => setTimeout(resolve, 200));
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await page.screenshot({ path: `${shots}/move${++index}.png` });
    console.log('clicked', point);
  }
} finally {
  await browser.close();
}
