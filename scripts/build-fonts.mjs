// ⚠️ 已过时（2027-01-01）：本脚本依赖 Google Fonts 在线 API 且面向旧版（根目录 public/）文案，
// 直接重跑会用旧文案子集覆盖 fonts-game.css 里的新离线子集（mashan-brush/zcool-game）。
// 现行做法见 README「性能优化」：fontsource 全量字体 + fontTools 离线裁剪（.runtime/rebuild-fonts.py）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const FONT_DIR = path.join(ROOT, 'public/assets/fonts');
const OUT_DIR = path.join(FONT_DIR, 'opt');
fs.mkdirSync(OUT_DIR, { recursive: true });

const GROUPS = {
  auth: ['public/login.html', 'public/register.html', 'public/auth.js', 'public/auth.css', 'src/auth.mjs', 'src/invites.mjs'],
  portal: ['public/index.html', 'public/portal.js', 'public/portal.css', 'public/cg.css', 'public/auth-bar.js'],
  game: ['public/game.html', 'public/app.js', 'public/styles.css', 'public/medieval.css', 'public/auth-bar.js', 'src/engine.mjs'],
  social: ['public/social.html', 'public/social.js', 'public/social.css', 'public/auth-bar.js', 'src/social.mjs'],
};
const FAMILIES = [
  { key: 'mashan', family: 'Ma Shan Zheng' },
  { key: 'zcool', family: 'ZCOOL XiaoWei' },
];
const LATIN_FAMILY = { key: 'imfell', family: 'IM Fell English SC' };
const LATIN_TEXT = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~·—…“”‘’';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_TEXT_BYTES = 5200;

function collectChars(files) {
  let text = '';
  for (const rel of files) {
    try { text += fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { /* skip missing */ }
  }
  const set = new Set();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 32 && cp !== 127 && !(cp >= 0xE000 && cp <= 0xF8FF)) set.add(ch);
  }
  // 常用数字与标点兜底，避免动态拼出的内容缺字
  for (const ch of ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;!?-()[]/·—…“”‘’《》') set.add(ch);
  return [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
}

function chunkChars(chars) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const ch of chars) {
    const enc = encodeURIComponent(ch);
    if (current.length && size + enc.length > MAX_TEXT_BYTES) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(ch);
    size += enc.length;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function fetchText(url) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function fetchBuffer(url) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastError;
}

function parseBlocks(css) {
  const blocks = [];
  const re = /@font-face\s*\{([\s\S]*?)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const body = m[1];
    const family = /font-family:\s*'([^']+)'/.exec(body)?.[1];
    const url = /url\((https:[^)]+)\)/.exec(body)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(body)?.[1];
    if (family && url) blocks.push({ family, url, range: (range || '').trim() });
  }
  return blocks;
}

const latinSource = fs.readFileSync(path.join(FONT_DIR, 'fonts.css'), 'utf8');
const latinBlock = /@font-face\s*\{[^}]*IM Fell English SC[^}]*\}/.exec(latinSource)?.[0];

const fontCache = new Map(); // 相同字符集的字体文件只下载一次
async function buildFamilyCss({ key, family }, chars) {
  let css = '';
  let bytes = 0;
  let files = 0;
  for (const chunk of chunkChars(chars)) {
    const text = chunk.join('');
    const cacheKey = `${family}|${text}`;
    let blocks = fontCache.get(cacheKey);
    if (!blocks) {
      const api = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&text=${encodeURIComponent(text)}&display=swap`;
      const fetched = await fetchText(api);
      blocks = parseBlocks(fetched);
      if (!blocks.length) throw new Error(`未取得字体块: ${family}`);
      fontCache.set(cacheKey, blocks);
    }
    for (const block of blocks) {
      const buf = await fetchBuffer(block.url);
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
      const fileName = `${key}-${hash}.woff2`;
      const target = path.join(OUT_DIR, fileName);
      if (!fs.existsSync(target)) fs.writeFileSync(target, buf);
      bytes += buf.length;
      files += 1;
      css += `@font-face {\n  font-family: '${family}';\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: url('/assets/fonts/opt/${fileName}') format('woff2');\n${block.range ? `  unicode-range: ${block.range};\n` : ''}}\n`;
    }
  }
  return { css, bytes, files };
}

const summary = [];
let latinCss = '';
try {
  const built = await buildFamilyCss(LATIN_FAMILY, [...LATIN_TEXT]);
  latinCss = built.css;
  summary.push({ group: 'latin', family: LATIN_FAMILY.family, files: built.files, kb: +(built.bytes / 1024).toFixed(1) });
} catch (error) {
  console.warn('拉丁字体子集失败，沿用原字体:', error.message);
  latinCss = /@font-face\s*\{[^}]*IM Fell English SC[^}]*\}/.exec(latinSource)?.[0]?.trim() || '';
}
for (const [group, files] of Object.entries(GROUPS)) {
  const chars = collectChars(files);
  let css = `/* 按页面裁剪的字体子集（构建脚本自动生成，勿手改） */\n${latinCss}\n`;
  for (const family of FAMILIES) {
    const built = await buildFamilyCss(family, chars);
    css += built.css;
    summary.push({ group, family: family.family, files: built.files, kb: +(built.bytes / 1024).toFixed(1) });
  }
  fs.writeFileSync(path.join(FONT_DIR, `fonts-${group}.css`), css);
  summary.push({ group, css: `fonts-${group}.css`, kb: +(Buffer.byteLength(css) / 1024).toFixed(1), chars: chars.length });
}
console.table(summary);
