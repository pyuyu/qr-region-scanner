const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const QR = require('qrcode');
const { chromium } = require('playwright');

test('真实框选仅识别选中区域，并在相邻标签打开网址', { timeout: 60000 }, async t => {
  const root = path.resolve(__dirname, '..');
  const url = 'https://example.com/qr-result';
  const text = '框选区域内的文字';
  const assets = new Map([['/', await readFile(path.join(__dirname, 'fixtures/page.html'))]]);
  for (const [name, value] of [['网址', url], ['文本', text], ['区域外', '不能识别此码']]) {
    assets.set('/' + name + '.png', await QR.toBuffer(value, { width: 160 }));
  }
  const server = http.createServer((req, res) => {
    const asset = assets.get(decodeURIComponent(req.url));
    res.writeHead(asset ? 200 : 404, { 'Content-Type': req.url === '/' ? 'text/html;charset=utf-8' : 'image/png' });
    res.end(asset);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', ignoreDefaultArgs: ['--disable-extensions'], executablePath: process.env.QR_CHROMIUM_PATH || undefined,
    headless: true, deviceScaleFactor: 2,
    args: ['--enable-unsafe-extension-debugging', ...(process.env.QR_CHROMIUM_PATH ? [] : ['--load-extension=' + root])]
  });
  t.after(() => context.close());
  const page = context.pages()[0];
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.locator('img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  const browserSession = await context.browser().newBrowserCDPSession();
  const { targetInfos } = await browserSession.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  assert.equal(targetInfos.length, 1);
  const { extensions } = await browserSession.send('Extensions.getExtensions');
  const loaded = extensions.find(ext => ext.path === root);
  const { id } = loaded || await browserSession.send('Extensions.loadUnpacked', { path: root });
  const ready = context.serviceWorkers().find(worker => new URL(worker.url()).hostname === id) ||
    await context.waitForEvent('serviceworker', { predicate: worker => new URL(worker.url()).hostname === id, timeout: 5000 });
  await ready.evaluate(() => chrome.runtime.getManifest().version);
  await browserSession.send('Extensions.triggerAction', { id, targetId: targetInfos[0].targetId });
  await page.getByText('拖拽框选二维码区域，Esc 取消').waitFor();
  await page.mouse.move(25, 25);
  await page.mouse.down();
  await page.mouse.move(400, 220, { steps: 8 });
  await page.mouse.up();
  await page.getByText('识别到 2 个二维码').waitFor();
  const rows = page.locator('article');
  assert.equal(await rows.count(), 2);
  assert.deepEqual(new Set(await rows.locator('summary').allTextContents()), new Set([url, text]));
  assert.equal(await rows.filter({ hasText: text }).getByRole('button', { name: '跳转' }).isDisabled(), true);
  const textRow = rows.filter({ hasText: text });
  await textRow.getByRole('button', { name: '复制' }).click();
  await textRow.getByText('已复制').waitFor();
  const jump = rows.filter({ hasText: url }).getByRole('button', { name: '跳转' });
  assert.equal(await jump.isEnabled(), true);
  await context.route(url, route => route.fulfill({ body: '已打开' }));
  const opened = context.waitForEvent('page');
  await jump.click();
  const destination = await opened;
  await destination.waitForURL(url);
  await destination.close();
  await page.bringToFront();

  // 重新框选空白区域，确认空状态、取消和重复激活均能正常收尾。
  await page.getByRole('button', { name: '重新框选' }).click();
  await page.mouse.move(40, 300);
  await page.mouse.down();
  await page.mouse.move(130, 390);
  await page.mouse.up();
  await page.getByText('未识别到二维码').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  for (let i = 0; i < 2; i++) await browserSession.send('Extensions.triggerAction', { id, targetId: targetInfos[0].targetId });
  const hint = page.getByText('拖拽框选二维码区域，Esc 取消');
  await hint.waitFor();
  assert.equal(await hint.count(), 1);
  await page.mouse.click(30, 30, { button: 'right' });
  await hint.waitFor({ state: 'detached' });

  // 内部页面拒绝注入时，后台应给当前标签设置受限提示。
  await page.goto('chrome://version/');
  const restricted = await ready.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await activate(tab);
    return chrome.action.getBadgeText({ tabId: tab.id });
  });
  assert.equal(restricted, '受限');
});
