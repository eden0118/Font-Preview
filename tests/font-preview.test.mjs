import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import opentype from 'opentype.js';
import { chromium } from 'playwright-core';

// Run npm run dev and install Chromium with npx playwright-core install chromium,
// or set FONTFLOW_BROWSER to a local Chromium-based browser executable.
const baseURL = process.env.FONTFLOW_TEST_URL ?? 'http://localhost:4000';
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.FONTFLOW_BROWSER });
});

after(async () => browser?.close());

function fontFile(styleName, characters, familyName = 'FontFlow Fixture') {
  const glyphs = [new opentype.Glyph({ name: '.notdef', advanceWidth: 500 })];
  for (const char of characters) {
    const path = new opentype.Path();
    path.moveTo(50, 0);
    path.lineTo(250, 600);
    path.lineTo(450, 0);
    path.close();
    glyphs.push(
      new opentype.Glyph({
        name: `uni${char.codePointAt(0).toString(16)}`,
        unicode: char.codePointAt(0),
        advanceWidth: 500,
        path,
      })
    );
  }
  const font = new opentype.Font({
    familyName,
    styleName,
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs,
  });
  return {
    name: `${styleName}.otf`,
    mimeType: 'font/otf',
    buffer: Buffer.from(font.toArrayBuffer()),
  };
}

const regular = fontFile('Regular', 'Aé');
const alternate = fontFile('Alternate', 'B');
const otherFamily = fontFile('Other', 'A', 'FontFlow Other');

async function withPage(path, run) {
  const page = await browser.newPage();
  try {
    await page.goto(new URL(path, baseURL).href);
    await run(page);
  } finally {
    await page.close();
  }
}

async function upload(page, id, file) {
  const input = page.locator(id);
  await input.evaluate(
    (element, { name, mimeType, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([new Uint8Array(bytes)], name, {
          type: mimeType,
          lastModified: 1,
        })
      );
      element.files = transfer.files;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { name: file.name, mimeType: file.mimeType, bytes: [...file.buffer] }
  );
  await page.getByText('正在分析字型...', { exact: true }).waitFor({ state: 'hidden' });
}

async function renderedFaces(page, text) {
  return page
    .locator('p[style*="font-family"]')
    .and(page.getByText(text, { exact: true }))
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const name = getComputedStyle(node).fontFamily.replace(/^["']|["']$/g, '');
        return {
          name,
          loaded: [...document.fonts].some(
            (face) => face.family === name && face.status === 'loaded'
          ),
        };
      })
    );
}

test('預覽接受字型有收錄但不在測試字集的字，並標出真正缺字', async () => {
  await withPage('/analysis', async (page) => {
    await upload(page, '#file-input-analysis', regular);
    await page.getByText('FontFlow Fixture', { exact: true }).first().waitFor();
    await page.getByPlaceholder('輸入預覽文字...').fill('éé Ж');
    assert.equal(await page.getByText(/^缺字:/).textContent(), '缺字: Ж');
    assert.match(await page.getByText(/預覽文字覆蓋率/).textContent(), /67%/);
  });
});

test('切換字型後重新上傳已分析的檔案，預覽仍會載入該字型', async () => {
  await withPage('/analysis', async (page) => {
    await upload(page, '#file-input-analysis', regular);
    await page.getByText('FontFlow Fixture', { exact: true }).first().waitFor();
    await page.getByPlaceholder('輸入預覽文字...').fill('A');
    assert.equal((await renderedFaces(page, 'A'))[0].loaded, true);
    await upload(page, '#file-input-analysis', otherFamily);
    await page.getByText('FontFlow Other', { exact: true }).first().waitFor();
    await upload(page, '#file-input-analysis', regular);
    await page.getByText('FontFlow Fixture', { exact: true }).first().waitFor();
    assert.equal((await renderedFaces(page, 'A'))[0].loaded, true);
  });
});

test('同字族的兩個字型可獨立預覽，移除一個不影響另一個', async () => {
  await withPage('/comparison', async (page) => {
    await upload(page, '#file-input-comparison', regular);
    await upload(page, '#file-input-comparison', alternate);
    await page.getByPlaceholder('輸入預覽文字...').fill('AB');
    const faces = await renderedFaces(page, 'AB');
    assert.equal(faces.length, 2);
    assert.ok(faces.every((face) => face.loaded));
    assert.notEqual(faces[0].name, faces[1].name);
    await page.getByRole('button', { name: '移除字型' }).first().click();
    assert.deepEqual(await renderedFaces(page, 'AB'), [faces[1]]);
    assert.equal(
      await page.evaluate(
        (family) => [...document.fonts].some((face) => face.family === family),
        faces[0].name
      ),
      false
    );

    await page.locator('header a[href="/"]').click();
    await page.waitForURL(new URL('/', baseURL).href);
    await page.waitForFunction(
      (family) => ![...document.fonts].some((face) => face.family === family),
      faces[1].name
    );
  });
});

test('比較欄位已滿時提示使用者，且不註冊額外字型', async () => {
  await withPage('/comparison', async (page) => {
    for (const fixture of [regular, alternate, otherFamily]) {
      await upload(page, '#file-input-comparison', fixture);
    }
    const registered = () => page.evaluate(() => [...document.fonts].map((face) => face.family));
    const beforeUpload = await registered();
    await upload(page, '#file-input-comparison', regular);
    await page.getByText('比較欄位已滿，請先移除一個字型。', { exact: true }).waitFor();
    assert.deepEqual(await registered(), beforeUpload);
  });
});
