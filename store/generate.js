const assert = require('node:assert/strict');
const { readFile, writeFile } = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const QR = require('qrcode');

const extensionPath = path.resolve(__dirname, '..');
const url = 'https://example.com/download';
const wifi = '会议室 A-302 Wi-Fi 密码：demo2026';

const promo = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>框选识别二维码</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    width: 440px;
    height: 280px;
    display: grid;
    place-items: center;
    text-align: center;
    color: white;
    font-family: system-ui, sans-serif;
    background: radial-gradient(ellipse at 50% 0%, #20535a, #142839 73%);
  }
  main { width: 100%; }
  .icon {
    position: relative;
    width: 110px;
    height: 110px;
    margin: 0 auto 15px;
    display: grid;
    place-items: center;
  }
  .icon::before, .icon::after {
    position: absolute;
    inset: 0;
    border: 2px solid #54e2d5;
    border-radius: 12px;
    content: "";
    clip-path: polygon(0 0, 26% 0, 26% 26%, 0 26%);
  }
  .icon::after { transform: rotate(180deg); }
  img { width: 78px; height: 78px; border-radius: 9px; }
  h1 { margin: 0; font-size: 34px; line-height: 1.25; letter-spacing: .025em; }
  p { margin: 10px 0 0; color: #54e2d5; font-size: 16px; line-height: 1.4; }
</style>
<main>
  <div class="icon"><img src="/icon.png" alt="" width="78" height="78"></div>
  <h1>框选识别二维码</h1>
  <p>框选即识别，一键跳转</p>
</main>
</html>`;

// 把演示页、宣传页和现场生成的二维码放到仅本机可访问的地址。
async function startServer() {
  const html = 'text/html; charset=utf-8';
  const png = 'image/png';
  const [demo, icon, downloadCode, wifiCode] = await Promise.all([
    readFile(path.join(__dirname, 'demo.html')),
    readFile(path.join(extensionPath, 'icons', '128.png')),
    QR.toBuffer(url, { width: 152 }),
    QR.toBuffer(wifi, { width: 152 }),
  ]);
  const assets = new Map([
    ['/', [html, demo]],
    ['/promo', [html, promo]],
    ['/icon.png', [png, icon]],
    ['/download.png', [png, downloadCode]],
    ['/wifi.png', [png, wifiCode]],
  ]);

  // 只提供上架素材所需的页面和图片。
  function serve(req, res) {
    const asset = assets.get(req.url);
    if (!asset) {
      res.writeHead(404).end();
      return;
    }
    const [type, body] = asset;
    res.writeHead(200, { 'Content-Type': type }).end(body);
  }

  const server = http.createServer(serve);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

// 通过浏览器的扩展操作入口点击当前标签页上的真实扩展。
async function activate(context) {
  const session = await context.browser().newBrowserCDPSession();
  try {
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    assert.equal(targetInfos.length, 1);
    const { extensions } = await session.send('Extensions.getExtensions');
    const loaded = extensions.find(extension => extension.path === extensionPath);
    const { id } = loaded || await session.send('Extensions.loadUnpacked', { path: extensionPath });
    const worker = context.serviceWorkers().find(item => new URL(item.url()).hostname === id) ||
      await context.waitForEvent('serviceworker', {
        predicate: item => new URL(item.url()).hostname === id,
        timeout: 5000,
      });
    await worker.evaluate(() => chrome.runtime.getManifest().version);
    await session.send('Extensions.triggerAction', { id, targetId: targetInfos[0].targetId });
  } finally {
    await session.detach();
  }
}

// 保存浏览器渲染结果，并确认 PNG 使用不含透明通道的 RGB 色彩类型。
async function saveScreenshot(page, filename) {
  const screenshot = await page.screenshot({ omitBackground: false });
  assert.equal(screenshot[25], 2, `${filename} 应为 RGB PNG`);
  await writeFile(path.join(__dirname, filename), screenshot);
  console.log(`已生成 ${filename}`);
}

// 拖拽包住两个二维码，在松开鼠标前后分别截取真实界面。
async function captureExtension(context, page) {
  await activate(context);
  await page.getByText('拖拽框选二维码区域，Esc 取消').waitFor();
  const cards = await page.locator('.cards').boundingBox();
  assert.ok(cards);
  // 选框包住两张资料卡，底部留出尺寸标签的位置。
  const { x, y, width, height } = cards;
  await page.mouse.move(x - 10, y - 8);
  await page.mouse.down();
  await page.mouse.move(x + width + 10, y + height + 20, { steps: 12 });
  await saveScreenshot(page, 'screenshot-1-select.png');
  await page.mouse.up();

  const panel = page.getByRole('dialog', { name: '二维码识别结果' });
  await panel.getByText('识别到 2 个二维码').waitFor();
  const rows = panel.locator('article');
  const summaries = rows.locator('summary');
  assert.deepEqual(new Set(await summaries.allTextContents()), new Set([url, wifi]));
  assert.equal(await rows.count(), 2);
  assert.ok(await rows.filter({ hasText: url }).getByRole('button', { name: '跳转' }).isEnabled());
  const wifiRow = rows.filter({ hasText: wifi });
  assert.ok(await wifiRow.getByRole('button', { name: '跳转' }).isDisabled());
  await wifiRow.getByText('此内容是文本，无法跳转').waitFor();

  // 如果系统字体较宽，就用扩展自带的展开操作显示全文。
  for (const summary of await summaries.all()) {
    if (await summary.evaluate(element => element.scrollWidth > element.clientWidth)) {
      await summary.click();
    }
  }
  await saveScreenshot(page, 'screenshot-2-result.png');
}

// 复用本地预览页渲染三个素材，结束后关闭浏览器和 HTTP 服务。
async function main() {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  let context;
  try {
    const executablePath = process.env.QR_CHROMIUM_PATH || undefined;
    context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      executablePath,
      headless: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      args: [
        '--enable-unsafe-extension-debugging',
        ...(!executablePath ? [`--load-extension=${extensionPath}`] : []),
      ],
    });
    const [page] = context.pages();
    await page.goto(base);
    await page.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    await captureExtension(context, page);

    await page.setViewportSize({ width: 440, height: 280 });
    await page.goto(`${base}/promo`);
    await page.locator('img').evaluate(img => img.decode());
    await saveScreenshot(page, 'promo-small-440x280.png');
  } finally {
    try {
      await context?.close();
    } finally {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
