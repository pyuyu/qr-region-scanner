# 框选识别二维码

一个 Chrome / Edge 浏览器扩展：在网页上拖拽框选一块区域，自动识别其中的二维码，网址可一键跳转，文本可一键复制。截图和识别全部在本机完成，不上传任何数据。

![识别结果示例](store/screenshot-2-result.png)

## 功能

- 点击扩展图标或按快捷键，在当前页面拖拽框选二维码所在区域
- 一次框选可识别多个二维码，框外的码不会被误识别
- 网址可「跳转」到相邻新标签页；缺少 `http(s)://` 的域名（如 `example.com/x`）自动补全为 HTTPS
- 文本可「复制」，长内容可点击展开全文
- 出于安全考虑，`javascript:`、`data:`、`file:` 等非网页链接不会被打开，并显示原因
- 兼容高分屏和页面缩放；Esc 或右键随时取消

## 安装

扩展暂未上架应用商店，需要以「开发者模式」手动安装，全程约 1 分钟，**不需要安装 Node.js 或 npm**。

### 第一步：下载

任选一种方式：

- **直接下载（推荐）**：点击 [下载最新版 qr-region-scanner.zip](https://github.com/pyuyu/qr-region-scanner/releases/latest/download/qr-region-scanner.zip)，然后**解压**到一个固定位置，例如 `文稿/浏览器扩展/qr-region-scanner`。
- **用 git 克隆**：
  ```bash
  git clone https://github.com/pyuyu/qr-region-scanner.git
  ```

> 解压或克隆后的文件夹就是扩展本身，浏览器每次启动都从这里读取。**安装后请不要删除或移动该文件夹**，否则扩展会失效。

### 第二步：加载到浏览器

**Chrome**

1. 地址栏输入 `chrome://extensions` 并回车。
2. 打开右上角的「开发者模式」开关。
3. 点击左上角「加载已解压的扩展程序」。
4. 选择第一步得到的文件夹（即直接包含 `manifest.json` 的那一层），点击「选择」。

**Edge**

1. 地址栏输入 `edge://extensions` 并回车。
2. 打开左侧的「开发人员模式」开关。
3. 点击「加载解压缩的扩展」，选择同一个文件夹。

### 第三步：固定到工具栏（可选）

点击浏览器工具栏的拼图图标 🧩，找到「框选识别二维码」，点击旁边的图钉，之后就能一键点击使用。

### 常见安装问题

- **提示「清单文件缺失或不可读」**：选错了文件夹层级。请选直接包含 `manifest.json` 的文件夹，而不是它的上一层或 zip 文件本身。
- **浏览器启动时提示「停用开发者模式扩展」**：这是 Chrome 对非商店扩展的常规提醒，点关闭即可，不影响使用。
- **想识别本地打开的 HTML / 图片文件**：在扩展管理页点该扩展的「详细信息」，打开「允许访问文件网址」。

## 使用

1. 打开含有二维码的网页。
2. 点击扩展图标，或按 **Alt+Shift+Q**（macOS 为 **Option+Shift+Q**）。
3. 按住鼠标拖拽，框住二维码（尽量包含码周围的一圈白边），松开即开始识别。
4. 在弹出的结果面板中点击「跳转」或「复制」；点「重新框选」可再识别其他区域，按 Esc 或点「关闭」退出。

框选时按 **Esc**、单击右键，或框出宽高不足 10 像素的区域都会取消。

快捷键可在 `chrome://extensions/shortcuts`（Edge 为 `edge://extensions/shortcuts`）修改；若与其他软件冲突，在这里换一个即可。

![框选示例](store/screenshot-1-select.png)

## 更新与卸载

- **更新**：重新下载 zip 并解压覆盖原文件夹（或在克隆目录执行 `git pull`），然后在扩展管理页点击该扩展卡片上的刷新按钮 ⟳。
- **卸载**：在扩展管理页点击「移除」，再删除文件夹即可。

## 权限与隐私

| 权限 | 用途 |
|---|---|
| `activeTab` | 仅在你点击图标或按快捷键时，临时获得当前标签页的访问权，用于截取可见画面 |
| `scripting` | 在当前页注入框选界面和本地解码器 |

扩展不申请「访问所有网站」权限，不在后台运行，不联网，不收集、不存储任何数据。解码库 jsQR 随扩展打包，不加载任何远程代码。

## 已知限制

- 浏览器内部页面（`chrome://` 等）、扩展商店和内置 PDF 查看器禁止扩展注入，此时图标会短暂显示「受限」。
- 只能识别当前可见区域内的内容，需要滚动才能看到的部分请先滚到可见位置。
- 二维码过度模糊、被遮挡，或多个码挨得太近时可能漏识别，缩小框选范围再试一次通常可以解决。
- 识别优先使用浏览器内置的 `BarcodeDetector`，不可用时回退到 jsQR；未识别到时会自动放大图像再试。

## 开发

```bash
npm ci                          # 安装测试依赖（扩展本身不依赖 npm）
npm test                        # 单元测试
npx playwright install chromium
npm run test:e2e                # 在真实浏览器中加载扩展，验证框选、识别与跳转
```

目录说明：

- `manifest.json`、`background.js`、`content.js`：扩展入口、截图与跳转、框选与结果界面
- `lib/decode.js`：二维码识别与网址判定（浏览器与 Node 测试共用）
- `vendor/jsQR.js`：jsQR 1.4.0 原版文件
- `test/`：单元测试与端到端测试
- `store/`：应用商店截图、宣传图及生成脚本

可通过环境变量 `QR_CHROMIUM_PATH` 指定支持扩展调试的 Chromium 可执行文件。

## English

**QR Region Scanner** — a Chrome/Edge extension (Manifest V3). Click the toolbar icon or press `Alt+Shift+Q`, drag a rectangle over any QR codes on the page, and it decodes them all locally. HTTP(S) links can be opened in a new tab; other content can be copied. No data leaves your browser.

Install: download [qr-region-scanner.zip](https://github.com/pyuyu/qr-region-scanner/releases/latest/download/qr-region-scanner.zip), unzip it, open `chrome://extensions`, enable *Developer mode*, click *Load unpacked*, and select the unzipped folder.

## 许可证

本项目以 [MIT 许可证](LICENSE) 开源。随附的 jsQR 使用 [Apache-2.0 许可证](vendor/jsQR.LICENSE)。
