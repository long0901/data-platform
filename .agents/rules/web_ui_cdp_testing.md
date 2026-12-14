# Quy Tắc & Mẫu Kiểm Thử Tự Động Web UI qua CDP (Chrome DevTools Protocol)

Tài liệu này chuẩn hóa quy trình kiểm thử Web UI bắt buộc theo quy định tại `AGENTS.md`.

## 1. Nguyên Tắc Cốt Lõi

1. **Mô phỏng người dùng thật (Real User Simulation)**:
   - Di chuyển chuột bằng event CDP: `Input.dispatchMouseEvent` với type `mouseMoved`.
   - Nhấp chuột bằng event CDP: `Input.dispatchMouseEvent` với type `mousePressed` và `mouseReleased`.
   - Nhập liệu bàn phím bằng event CDP: `Input.insertText` theo từng ký tự kèm độ trễ tự nhiên (50–100ms per keystroke).
   - Tuyệt đối không dùng `element.value = ...` hoặc gán thuộc tính DOM thô vì sẽ làm bỏ qua các event listener của React/Next.js (`onChange`, `onInput`).

2. **Bằng chứng trực quan (Visual Evidence)**:
   - Mỗi luồng kiểm thử phải chụp ảnh màn hình lưu vào thư mục `<appDataDir>/brain/<conversation-id>/`.
   - Đính kèm trực tiếp vào carousel trong `walkthrough.md` với caption mô tả rõ ràng.

## 2. Script Mẫu (Node.js + Playwright CDP)

```javascript
import { chromium } from 'playwright';
import path from 'path';

async function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function verifyUI(artifactDir, url) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(artifactDir, '01_initial_view.png') });

  // Mouse move & click simulation
  const targetBtn = page.locator('button:has-text("Action")').first();
  const box = await targetBtn.boundingBox();
  if (box) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    await delay(100);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      button: 'left',
      clickCount: 1,
    });
    await delay(80);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      button: 'left',
    });
  }

  // Keyboard typing simulation
  const input = page.locator('input[placeholder="..."]').first();
  await input.focus();
  for (const char of "text_input") {
    await cdp.send('Input.insertText', { text: char });
    await delay(50 + Math.random() * 50);
  }

  await page.screenshot({ path: path.join(artifactDir, '02_action_completed.png') });
  await browser.close();
}
```
