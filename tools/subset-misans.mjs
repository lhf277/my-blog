import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import subsetFont from 'subset-font';

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const SRC_FONT = path.join(ROOT, 'fonts-src', 'MiSans-Regular.woff2');
const OUT_FONTS_DIR = path.join(PUBLIC_DIR, 'fonts');
const MAIN_CSS = path.join(PUBLIC_DIR, 'css', 'main.css');
const EXT_CHUNK_SIZE = 220;

// Basic ASCII + common CJK punctuation + Stellaris dynamic UI strings
const BASE_CHARS =
  Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') +
  '，。、；：？！“”‘’（）【】《》—…·～￥©®™°±×÷•' +
  '刚刚分钟前小时前天前个月前切换到跟随系统配色浅色深色模式文章内容可能已经过时复制已复制没有找到内容！加载中请求超时出错了视频万';

async function collectHtmlFiles(dir, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectHtmlFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

function extractVisibleText(html) {
  return decodeEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function toUnicodeRange(chars) {
  const cps = chars
    .map((c) => c.codePointAt(0))
    .filter((cp) => cp >= 0x20)
    .sort((a, b) => a - b);
  const ranges = [];
  let i = 0;
  while (i < cps.length) {
    const start = cps[i];
    let end = start;
    while (i + 1 < cps.length && cps[i + 1] === end + 1) {
      i++;
      end = cps[i];
    }
    ranges.push(
      start === end
        ? `U+${start.toString(16).toUpperCase()}`
        : `U+${start.toString(16).toUpperCase()}-${end.toString(16).toUpperCase()}`
    );
    i++;
  }
  return ranges.join(',');
}

async function main() {
  const start = Date.now();
  const htmlFiles = await collectHtmlFiles(PUBLIC_DIR);
  if (htmlFiles.length === 0) {
    console.warn('[subset-misans] No HTML files found in public/. Skipping.');
    return;
  }

  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  const coreSet = new Set(Array.from(BASE_CHARS));
  const freqMap = new Map();

  for (const file of htmlFiles) {
    const html = await fs.readFile(file, 'utf8');
    const text = extractVisibleText(html);
    const isHome = path.resolve(file) === path.resolve(indexPath);
    const seenInFile = new Set();
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20) continue;
      if (isHome) coreSet.add(ch);
      if (!seenInFile.has(ch)) {
        seenInFile.add(ch);
        freqMap.set(ch, (freqMap.get(ch) || 0) + 1);
      }
    }
  }

  // Remaining characters not in core, ordered by cross-page frequency (most common first)
  const extChars = Array.from(freqMap.keys())
    .filter((ch) => !coreSet.has(ch))
    .sort((a, b) => (freqMap.get(b) - freqMap.get(a)) || (a.codePointAt(0) - b.codePointAt(0)));

  const chunks = [
    { name: 'core', chars: Array.from(coreSet) },
  ];
  for (let i = 0; i < extChars.length; i += EXT_CHUNK_SIZE) {
    chunks.push({
      name: `ext${Math.floor(i / EXT_CHUNK_SIZE) + 1}`,
      chars: extChars.slice(i, i + EXT_CHUNK_SIZE),
    });
  }

  const srcBuf = await fs.readFile(SRC_FONT);
  await fs.mkdir(OUT_FONTS_DIR, { recursive: true });

  // Clean old generated misans*.woff2 files
  const existing = await fs.readdir(OUT_FONTS_DIR);
  for (const name of existing) {
    if (/^misans[.-].*\.woff2$/.test(name)) {
      await fs.unlink(path.join(OUT_FONTS_DIR, name));
    }
  }

  const cssRules = [];
  let coreFontUrl = '';
  let totalBytes = 0;
  const stats = [];

  for (const chunk of chunks) {
    const sorted = [...chunk.chars].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    const text = sorted.join('');
    const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 8);
    const fileName = `misans-${chunk.name}.${hash}.woff2`;
    const fontUrl = `/fonts/${fileName}`;
    if (chunk.name === 'core') coreFontUrl = fontUrl;

    const buf = await subsetFont(srcBuf, text, {
      targetFormat: 'woff2',
      noLayoutClosure: true,
    });
    await fs.writeFile(path.join(OUT_FONTS_DIR, fileName), buf);
    totalBytes += buf.length;

    const range = toUnicodeRange(sorted);
    cssRules.push(
      `@font-face{font-family:'MiSans';font-style:normal;font-weight:400;font-display:swap;src:url('${fontUrl}') format('woff2');unicode-range:${range};}`
    );
    stats.push(`${chunk.name}(${sorted.length}c:${(buf.length / 1024).toFixed(1)}KB)`);
  }

  // Prepend @font-face rules to public/css/main.css (idempotent)
  const fontCssBlock = `/*misans-start*/${cssRules.join('')}/*misans-end*/`;
  const mainCss = await fs.readFile(MAIN_CSS, 'utf8');
  const cleanedCss = mainCss
    .replace(/^\/\*misans-start\*\/[\s\S]*?\/\*misans-end\*\//, '')
    .replace(/^@font-face\{font-family:'MiSans';[^}]*\}/, '');
  await fs.writeFile(MAIN_CSS, fontCssBlock + cleanedCss, 'utf8');

  // Preload ONLY the small core font chunk in every HTML <head>
  const preloadTag = `<link rel="preload" as="font" type="font/woff2" href="${coreFontUrl}" crossorigin>`;
  for (const file of htmlFiles) {
    const html = await fs.readFile(file, 'utf8');
    const cleanedHtml = html.replace(
      /<link rel="preload" as="font" type="font\/woff2" href="\/fonts\/misans[^"]+\.woff2" crossorigin>/g,
      ''
    );
    const updatedHtml = cleanedHtml.replace('</head>', `${preloadTag}</head>`);
    if (updatedHtml !== html) {
      await fs.writeFile(file, updatedHtml, 'utf8');
    }
  }

  console.log(
    `[subset-misans] ${htmlFiles.length} HTML files -> ${coreSet.size + extChars.length} chars -> ${chunks.length} chunks (${(totalBytes / 1024).toFixed(1)} KB total) [${stats.join(', ')}] in ${Date.now() - start} ms`
  );
}

main().catch((err) => {
  console.error('[subset-misans] Failed:', err);
  process.exit(1);
});
