// 每次点击启动一个独立会话，先清理已有浮层及监听器。
(function start() {
  if (document.contentType === 'application/pdf') return false;
  globalThis.qrRegionClose?.();
  const lifetime = new AbortController();
  const previous = document.activeElement;
  const host = document.createElement('div');
  host.setAttribute('popover', 'manual');
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;pointer-events:none!important;z-index:2147483647!important';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    *{box-sizing:border-box} .area,.panel{font:14px/1.5 system-ui,sans-serif;color:#18222c;pointer-events:auto}
    .area{position:absolute;inset:0;overflow:hidden;cursor:crosshair;touch-action:none;user-select:none;background:#14283955}
    .drag{background:transparent}.rect{position:absolute;border:2px solid #54e2d5;box-shadow:0 0 0 99999px #14283977;pointer-events:none}
    .hint,.size{position:absolute;border-radius:5px;background:#142839;color:white;padding:4px 10px;pointer-events:none}
    .hint{top:12px;left:50%;transform:translateX(-50%);white-space:nowrap}.size{bottom:2px;right:2px}
    .panel{position:absolute;width:min(350px,calc(100% - 16px));max-height:calc(100% - 16px);overflow:auto;padding:16px;background:white;border:1px solid #aabac5;border-radius:10px;box-shadow:0 6px 30px #14283944}
    header,footer,.actions{display:flex;align-items:center;gap:8px}header{justify-content:space-between;font-size:16px}
    article{margin:12px 0;padding-top:10px;border-top:1px solid #d6dfe3}summary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
    details[open] summary{white-space:pre-wrap;overflow-wrap:anywhere}.actions{margin-top:6px}.tag{margin-right:auto;color:#485f69}
    button{font:inherit;cursor:pointer;padding:3px 9px;background:#f3f7f8;border:1px solid #b6c5ca;border-radius:5px;color:#132f39}
    button:disabled{cursor:default;color:#777}small{color:#556;display:block;margin-top:4px}footer{margin-top:12px}
  `;
  root.append(style);
  let area, panel, origin, box, size, anchor, observer;

  // 清理会话，也让已开始的异步识别放弃渲染。
  function close() {
    const restore = document.activeElement === host;
    lifetime.abort();
    observer?.disconnect();
    host.remove();
    delete globalThis.qrRegionClose;
    if (restore && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  }
  globalThis.qrRegionClose = close;

  // 创建隔离 DOM 节点，全部外部文本均以纯文本写入。
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }

  // 创建按钮并绑定点击操作。
  function button(parent, label, handler) {
    const el = add(parent, 'button', label);
    el.type = 'button';
    el.addEventListener('click', event => {
      if (event.isTrusted) handler(event);
    });
    return el;
  }

  // 将指针坐标限制在当前视口。
  function point(e) {
    return { x: Math.max(0, Math.min(innerWidth, e.clientX)), y: Math.max(0, Math.min(innerHeight, e.clientY)) };
  }

  // 更新拖动矩形，支持四个方向。
  function draw(e) {
    if (!origin || origin.id !== e.pointerId) return;
    const p = point(e);
    anchor = { x: Math.min(origin.x, p.x), y: Math.min(origin.y, p.y), w: Math.abs(p.x - origin.x), h: Math.abs(p.y - origin.y) };
    Object.assign(box.style, { left: anchor.x + 'px', top: anchor.y + 'px', width: anchor.w + 'px', height: anchor.h + 'px' });
    size.textContent = Math.round(anchor.w) + ' × ' + Math.round(anchor.h);
  }

  // 等待浏览器完成一帧绘制。
  function frame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  // 移去遮罩，截图并按图片实际比例裁剪后识别。
  async function capture() {
    host.remove();
    area.remove();
    const width = innerWidth, height = innerHeight;
    try {
      await frame();
      await frame();
      if (lifetime.signal.aborted) return;
      const reply = await chrome.runtime.sendMessage({ type: 'capture' });
      if (reply.error) throw new Error(reply.error);
      const img = new Image();
      img.src = reply.data;
      await img.decode();
      if (lifetime.signal.aborted) return;
      if (width !== innerWidth || height !== innerHeight) throw new Error('页面大小已改变，请重新框选');
      const scale = img.naturalWidth / width;
      const x = Math.floor(anchor.x * scale), y = Math.floor(anchor.y * scale);
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(img.naturalWidth, Math.ceil((anchor.x + anchor.w) * scale)) - x;
      canvas.height = Math.min(img.naturalHeight, Math.ceil((anchor.y + anchor.h) * scale)) - y;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const hits = await qrRegionDecode.decode(ctx.getImageData(0, 0, canvas.width, canvas.height), jsQR, globalThis.BarcodeDetector);
      if (!lifetime.signal.aborted) results(hits);
    } catch (error) {
      if (!lifetime.signal.aborted) results([], error.message?.startsWith('页面') ? error.message : '截图或识别失败，请稍后重新框选');
    }
  }

  // 在选区附近摆放结果，并随展开、窗口变化调整边界。
  function place() {
    if (!panel) return;
    panel.style.left = Math.max(8, Math.min(anchor.x, innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(anchor.y + anchor.h + 6, innerHeight - panel.offsetHeight - 8)) + 'px';
  }

  // 使用系统剪贴板，在普通 HTTP 页面尝试通过选中文本复制。
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const input = add(panel, 'textarea');
      input.value = text;
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      if (!ok) throw new Error('复制失败');
    }
  }

  // 显示识别内容和可用操作。
  function results(hits, error) {
    mount();
    panel = add(root, 'section', undefined, 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '二维码识别结果');
    const header = add(panel, 'header');
    add(header, 'strong', error || (hits.length ? '识别到 ' + hits.length + ' 个二维码' : '未识别到二维码'));
    const dismiss = button(header, '关闭', close);
    for (const text of hits) {
      const info = qrRegionDecode.classify(text);
      const item = add(panel, 'article');
      add(add(item, 'details'), 'summary', text).title = text;
      const actions = add(item, 'div', undefined, 'actions');
      add(actions, 'span', info.type, 'tag');
      const open = button(actions, '跳转', async () => {
        try {
          const reply = await chrome.runtime.sendMessage({ type: 'open-url', url: info.href });
          if (reply.error) throw new Error();
        } catch { status.textContent = '打开失败，请重试'; }
      });
      open.disabled = !info.href;
      button(actions, '复制', async () => {
        try { await copy(text); status.textContent = '已复制'; }
        catch { status.textContent = '复制失败，请展开并手动复制'; }
      });
      if (info.reason) add(item, 'small', info.reason);
      const status = add(item, 'small');
      status.setAttribute('aria-live', 'polite');
    }
    button(add(panel, 'footer'), '重新框选', start);
    observer = new ResizeObserver(place);
    observer.observe(panel);
    window.addEventListener('resize', place, { signal: lifetime.signal });
    place();
    dismiss.focus({ preventScroll: true });
  }

  // 将界面挂到顶层，以便覆盖页面自身的固定元素。
  function mount() {
    document.documentElement.append(host);
    host.showPopover?.();
  }

  mount();
  area = add(root, 'div', undefined, 'area');
  area.tabIndex = -1;
  area.focus({ preventScroll: true });
  add(area, 'div', '拖拽框选二维码区域，Esc 取消', 'hint');
  // 拖动期间保持视口稳定，并接收离开矩形后的指针事件。
  area.addEventListener('wheel', e => e.preventDefault(), { passive: false });
  area.onpointerdown = e => {
    if (e.button !== 0 || origin) return;
    origin = { ...point(e), id: e.pointerId };
    area.setPointerCapture(e.pointerId);
    area.classList.add('drag');
    box = add(area, 'div', undefined, 'rect');
    size = add(box, 'span', '', 'size');
    draw(e);
  };
  area.onpointermove = draw;
  // 松开后按最终坐标确认选区。
  area.onpointerup = e => {
    if (origin?.id !== e.pointerId) return;
    draw(e);
    origin = null;
    if (anchor.w < 10 || anchor.h < 10) close();
    else void capture();
  };
  area.onpointercancel = close;
  area.oncontextmenu = e => { e.preventDefault(); close(); };
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, { capture: true, signal: lifetime.signal });
  return true;
})();
