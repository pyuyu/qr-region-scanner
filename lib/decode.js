// 创建识别模块，同时供浏览器和 Node 测试使用。
(function install(scope) {
  // 判断扫码内容能否作为网页地址打开，保留原文供展示和复制。
  function classify(raw) {
    const value = raw.trim();
    // 无协议时要求顶级域名至少 2 位且含字母，避免把 1.2.3 这类版本号当成 IP 地址。
    const domain = /^(?:[\p{L}\d-]+\.)+(?=[\p{L}\d-]*\p{L})[\p{L}\d-]{2,}(?::\d+)?(?:[/?#]|$)/u;
    const explicit = /^https?:\/\//i.test(value);
    if ((explicit || domain.test(value)) && !/[\s\\\u0000-\u001f]/u.test(value)) {
      try {
        const url = new URL(explicit ? value : 'https://' + value);
        if (['http:', 'https:'].includes(url.protocol)) return { type: '网址', href: url.href };
      } catch { /* 格式无效时继续按文本处理。 */ }
    }
    const reason = /^[a-z][\w+.-]*:/i.test(value) ? '仅支持有效的 HTTP 或 HTTPS 网址' : '此内容是文本，无法跳转';
    return { type: '文本', href: null, reason };
  }

  // 沿四边形各边取扫描线交点，将已识别的码和少量边缘涂白。
  function erase(pixels, width, height, location) {
    const corners = [location.topLeftCorner, location.topRightCorner, location.bottomRightCorner, location.bottomLeftCorner];
    const cx = corners.reduce((sum, p) => sum + p.x, 0) / 4;
    const cy = corners.reduce((sum, p) => sum + p.y, 0) / 4;
    const points = corners.map(p => ({ x: p.x + Math.sign(p.x - cx) * 2, y: p.y + Math.sign(p.y - cy) * 2 }));
    const ys = points.map(p => p.y);
    const end = Math.min(height, Math.ceil(Math.max(...ys)));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < end; y++) {
      const xs = [];
      for (let i = 0; i < 4; i++) {
        const a = points[i], b = points[(i + 1) % 4];
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
      }
      if (xs.length < 2) continue;
      const left = Math.max(0, Math.floor(Math.min(...xs)));
      const right = Math.min(width, Math.ceil(Math.max(...xs)) + 1);
      pixels.fill(255, (y * width + left) * 4, (y * width + right) * 4);
    }
  }

  // 相邻二维码的定位点有时会被配成同一个码，使用相互覆盖的局部窗口分开定位。
  function locate(pixels, width, height, reader, budget) {
    const options = { inversionAttempts: 'attemptBoth' };
    budget.remaining--;
    const hit = reader(pixels, width, height, options);
    if (hit || !budget.remaining || Math.max(width, height) < 60) return hit;
    const w = width > height * 0.8 ? Math.ceil(width * 0.56) : width;
    const h = height > width * 0.8 ? Math.ceil(height * 0.56) : height;
    const xs = w === width ? [0] : [0, Math.floor((width - w) / 2), width - w];
    const ys = h === height ? [0] : [0, Math.floor((height - h) / 2), height - h];
    const tile = new Uint8ClampedArray(w * h * 4);
    for (const y of ys) {
      for (const x of xs) {
        if (budget.remaining === 0) return null;
        budget.remaining--;
        for (let row = 0; row < h; row++) {
          const start = ((row + y) * width + x) * 4;
          tile.set(pixels.subarray(start, start + w * 4), row * w * 4);
        }
        const local = reader(tile, w, h, options);
        if (!local) continue;
        // 涂白时使用原图坐标。
        for (const key of ['topLeftCorner', 'topRightCorner', 'bottomRightCorner', 'bottomLeftCorner']) {
          local.location[key].x += x;
          local.location[key].y += y;
        }
        return local;
      }
    }
    return null;
  }

  // 用本地 jsQR 逐个识别，复制像素以保留重试所需的原图。
  function scan(image, reader) {
    const pixels = new Uint8ClampedArray(image.data);
    const found = new Set();
    const budget = { remaining: 10 };
    while (budget.remaining > 0) {
      const hit = locate(pixels, image.width, image.height, reader, budget);
      if (!hit) break;
      found.add(hit.data);
      erase(pixels, image.width, image.height, hit.location);
    }
    return [...found];
  }

  // 用最近邻插值放大，保留二维码模块的硬边缘，限制极端长宽比的内存开销。
  function enlarge(image) {
    const { width, height, data } = image;
    const scale = Math.min(Math.max(2, Math.ceil(300 / Math.min(width, height))), Math.floor(Math.sqrt(16000000 / (width * height))));
    if (scale < 2) return null;
    const w = width * scale, h = height * scale;
    const pixels = new Uint8ClampedArray(w * h * 4);
    // 每个 RGBA 像素作为一个整体复制，同一行放大后复用于后续行。
    const source = new Uint32Array(data.buffer, data.byteOffset, width * height);
    const target = new Uint32Array(pixels.buffer);
    for (let y = 0; y < height; y++) {
      const rowStart = y * scale * w;
      for (let x = 0; x < width; x++) {
        const start = rowStart + x * scale;
        target.fill(source[y * width + x], start, start + scale);
      }
      for (let i = 1; i < scale; i++) {
        target.copyWithin(rowStart + i * w, rowStart, rowStart + w);
      }
    }
    return { data: pixels, width: w, height: h };
  }

  // 优先使用系统多码检测器，无结果或不可用时使用本地解码器并尝试放大。
  async function decode(image, reader, Detector) {
    if (Detector) {
      try {
        if ((await Detector.getSupportedFormats()).includes('qr_code')) {
          const detector = new Detector({ formats: ['qr_code'] });
          const hits = await detector.detect(image);
          if (hits.length) return [...new Set(hits.map(hit => hit.rawValue))];
        }
      } catch { /* 系统检测器可能因平台、权限或图片格式无法使用。 */ }
    }
    const results = scan(image, reader);
    if (results.length) return results;
    const bigger = enlarge(image);
    return bigger ? scan(bigger, reader) : [];
  }

  const api = { classify, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.qrRegionDecode = api;
})(globalThis);
