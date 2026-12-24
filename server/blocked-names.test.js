import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const source = fileURLToPath(new URL('../client/src', import.meta.url));
const BLOCKED = /^(?:[Aa]ds?(?![a-z])|[Aa]dvert|[Bb]anner|[Ss]ponsor)/;

function endOfBraces(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return text.length;
}

function namesInCode(text) {
  const values = [];
  for (const { 0: start, index } of text.matchAll(/(?:className|class|id)=(?=["'{])/g)) {
    const from = index + start.length;
    const to = text[from] === '{' ? endOfBraces(text, from) : text.indexOf(text[from], from + 1);
    values.push(text.slice(from, to));
  }
  for (const [, value] of text.matchAll(/(?:\.className\s*=|classList\.\w+\()\s*([^;)]+)/g)) values.push(value);
  return values.flatMap((value) => value.match(/(?<=["'`\s])[A-Za-z][\w-]*/g) ?? []);
}

const namesInStyles = (text) => [...text.replace(/url\([^)]*\)|#[0-9a-f]{3,8}\b/gi, '').matchAll(/[.#]([A-Za-z][\w-]*)/g)].map(([, name]) => name);

function blockedNames(file, text) {
  const names = /\.css$/.test(file) ? namesInStyles(text) : /\.(jsx?|html)$/.test(file) ? namesInCode(text) : [];
  return [...file.split(/[\\/]/), ...names].filter((name) => BLOCKED.test(name));
}

test('no class, id or file has a name that ad blockers hide', () => {
  const files = readdirSync(source, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  assert.ok(files.length > 50);
  const found = files.flatMap((entry) => {
    const full = path.join(entry.parentPath, entry.name);
    const file = path.relative(source, full);
    return blockedNames(file, readFileSync(full, 'utf8')).map((name) => `${file}: ${name}`);
  });
  assert.deepEqual(found, []);
});

test('the check finds blocked names wherever they are written', () => {
  assert.deepEqual(blockedNames('a.css', '.st .ad-head, #ads { color: #ad1457; } .banner{} .admin{} .add-row{}'), ['ad-head', 'ads', 'banner']);
  assert.deepEqual(blockedNames('a.jsx', '<p className="st ad" id="sponsor-1" />'), ['ad', 'sponsor-1']);
  assert.deepEqual(blockedNames('a.jsx', "<p className={`dash ${on ? 'adBox' : ''}`}>{t('no ads here')}</p>"), ['adBox']);
  assert.deepEqual(blockedNames('a.js', "el.classList.add('ad_top'); el.className = 'ads';"), ['ad_top', 'ads']);
  assert.deepEqual(blockedNames(path.join('pages', 'ad-list.js'), ''), ['ad-list.js']);
});
