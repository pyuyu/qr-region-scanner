const test = require('node:test');
const assert = require('node:assert/strict');
const QR = require('qrcode');
const jsQR = require('../vendor/jsQR');
const { classify, decode } = require('../lib/decode');

// 在白底上并排绘制任意数量的真实二维码。
function fixture(texts, scale = 5) {
  const matrices = texts.map(text => QR.create(text).modules);
  const sizes = matrices.map(matrix => (matrix.size + 8) * scale);
  const width = sizes.reduce((sum, n) => sum + n, 0) || 100;
  const height = Math.max(30, ...sizes);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let left = 0;
  for (const matrix of matrices) {
    for (let y = 0; y < matrix.size * scale; y++) {
      for (let x = 0; x < matrix.size * scale; x++) {
        if (matrix.get(Math.floor(y / scale), Math.floor(x / scale))) {
          const pos = ((y + scale * 4) * width + left + x + scale * 4) * 4;
          data.fill(0, pos, pos + 3);
        }
      }
    }
    left += (matrix.size + 8) * scale;
  }
  return { width, height, data };
}

test('单个二维码', async () => assert.deepEqual(await decode(fixture(['一']), jsQR), ['一']));
test('同图三个二维码', async () => assert.deepEqual(new Set(await decode(fixture(['一','二','三']), jsQR)), new Set(['一','二','三'])));
test('重复内容只返回一次', async () => assert.deepEqual(await decode(fixture(['一','一']), jsQR), ['一']));
test('空白图', async () => assert.deepEqual(await decode(fixture([]), jsQR), []));
test('小图在原尺寸无法解码，放大后可识别', async () => {
  const image = fixture(['tiny'], 1);
  assert.equal(jsQR(image.data, image.width, image.height), null);
  assert.deepEqual(await decode(image, jsQR), ['tiny']);
});
test('网址补全和跳转限制', () => {
  assert.equal(classify('https://a.com').href, 'https://a.com/');
  assert.equal(classify('example.com/x').href, 'https://example.com/x');
  for (const value of ['javascript:alert(1)', 'data:text/html,test', 'file:///test', 'chrome://settings', '普通中文文本', '1.2.3', 'v2.0']) assert.equal(classify(value).href, null);
  assert.equal(classify('例子.中国/路径').type, '网址');
  assert.equal(classify('http://10.0.0.1:8080/a').href, 'http://10.0.0.1:8080/a');
});

test('系统检测成功时合并重复文本', async () => {
  // 模拟声明支持二维码的系统检测器。
  class Detector {
    // 返回当前平台支持的格式。
    static async getSupportedFormats() { return ['qr_code']; }
    // 模拟同一内容在图像中出现两次。
    async detect() { return [{ rawValue: '甲' }, { rawValue: '乙' }, { rawValue: '甲' }]; }
  }
  assert.deepEqual(await decode(fixture([]), undefined, Detector), ['甲', '乙']);
});
test('系统检测异常时回退', async () => {
  // 模拟存在但不可用的系统实现。
  class Detector {
    // 返回支持的识别格式。
    static async getSupportedFormats() { return ['qr_code']; }
    // 模拟平台检测服务临时失败。
    async detect() { throw new Error('系统识别不可用'); }
  }
  assert.deepEqual(await decode(fixture(['回退']), jsQR, Detector), ['回退']);
});
