// Clicks through the local client with CDP and saves screenshots, so the shop
// and challenge panels can be inspected without a human. Test harness only.
import { launchBrowser } from './browser.mjs';

const chrome =
  process.env.WORLD_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = process.env.WORLD_ORIGIN || 'http://127.0.0.1:8083';
const shots = process.env.WORLD_SHOTS || 'C:/Users/Tima/AppData/Local/Temp';
// Clicks as "x,y" pairs; a pause and a screenshot follow each one.
const actions = (process.env.WORLD_CLICKS || '640,313')
  .split(';')
  .filter(Boolean);

const browser = await launchBrowser(chrome, { allowedHosts: [] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.WORLD_WAIT_MS || 10000)));
  let index = 0;
  for (const action of actions) {
    if (action.startsWith('type:')) {
      await cdp.send('Input.insertText', { text: action.slice(5) });
    } else {
      const [x, y] = action.split(',').map(Number);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cdp.send('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          clickCount: 1,
        });
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.WORLD_CLICK_WAIT_MS || 2500)));
    await page.screenshot({ path: `${shots}/step${++index}.png` });
    console.log('did', action, '->', `${shots}/step${index}.png`);
  }
} finally {
  await browser.close();
}
