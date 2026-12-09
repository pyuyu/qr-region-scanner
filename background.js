// 恢复按钮的默认提示。
async function clearBadge(tabId) {
  await chrome.action.setBadgeText({ tabId, text: '' });
  await chrome.action.setTitle({ tabId, title: '框选识别二维码' });
}

// 向当前标签注入框选工具，受限页面通过图标反馈。
async function activate(tab) {
  if (tab.id == null) return;
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['vendor/jsQR.js', 'lib/decode.js', 'content.js'] });
    if (injection?.result !== true) throw new Error('该页面不支持');
    await clearBadge(tab.id);
  } catch {
    try {
      await chrome.action.setTitle({ tabId: tab.id, title: '该页面不支持' });
      await chrome.action.setBadgeText({ tabId: tab.id, text: '受限' });
      setTimeout(() => clearBadge(tab.id).catch(() => {}), 2500);
    } catch { /* 标签可能已关闭。 */ }
  }
}
chrome.action.onClicked.addListener(activate);

// 验证标签仍在前台，避免用户切换标签时截取其他页面。
async function requireActive(tab) {
  const [active] = await chrome.tabs.query({ windowId: tab.windowId, active: true });
  if (active?.id !== tab.id) throw new Error('请返回原标签页重新框选');
}

// 只处理顶层扩展脚本请求，打开前再次验证网址协议。
async function handle(message, sender) {
  const tab = sender.tab;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || tab?.id == null) throw new Error('请求来源无效');
  if (message.type === 'capture') {
    await requireActive(tab);
    const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    await requireActive(tab);
    return { data };
  }
  const url = new URL(message.url);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('仅支持网页地址');
  await chrome.tabs.create({ windowId: tab.windowId, url: url.href, index: tab.index + 1, openerTabId: tab.id });
  return {};
}

// 保持异步消息通道直至截图或打开操作结束。
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!['capture', 'open-url'].includes(message?.type)) return false;
  handle(message, sender).then(respond, () => respond({ error: '操作失败，请返回原标签页稍后重试' }));
  return true;
});
