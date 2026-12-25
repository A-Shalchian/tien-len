import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LANGS } from '../client/src/i18n/routes.js';
import { GAMES } from '../client/src/games.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const { parse } = createRequire(path.join(root, 'client/package.json'))('@babel/parser');

const OTHER = Object.keys(LANGS).filter((code) => code !== 'en');
const books = Object.fromEntries(await Promise.all(OTHER.map(async (code) => {
  const { default: lines, patterns } = await import(`../client/src/i18n/${code}.js`);
  return [code, { lines, patterns }];
})));

const NOT_TEXT = [
  'Tiến Lên', 'Chặt chồng', 'Tứ quý', 'Sảnh rồng', 'Tới trắng', 'Thối heo', 'Bích, chuồn, rô, cơ', 'Arash Shalchian', 'Software Developer & IT Support', 'GitHub', 'LinkedIn', 'Google', 'Neon', 'Render',
];
const SKIP_CALLS = /^(console\.\w+|require|import|querySelector\w*|matchMedia|getContext)$/;

function filesIn(folder, match) {
  return readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && match.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !/node_modules|[\\/]i18n[\\/]|emote-catalog/.test(file));
}

function walk(node, visit, parents = []) {
  if (!node || typeof node.type !== 'string') return;
  if (visit(node, parents) === false) return;
  const next = [...parents, node];
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object') walk(child, visit, next);
  }
}

const nameOf = (node) => (node.type === 'MemberExpression' ? `${nameOf(node.object)}.${nameOf(node.property)}` : node.name ?? '');

function textsIn(code) {
  const tree = parse(code, { sourceType: 'module', plugins: ['jsx'] });
  const texts = { asked: new Set(), written: new Set() };
  walk(tree.program, (node, parents) => {
    if (/^(Import|Export(All|Named))\w*Declaration$/.test(node.type) && node.source) return false;
    if (node.type === 'CallExpression') {
      const name = nameOf(node.callee);
      if (SKIP_CALLS.test(name) || SKIP_CALLS.test(name.split('.').pop())) return false;
      const collect = (arg) => {
        if (arg?.type === 'StringLiteral') texts.asked.add(arg.value);
        if (arg?.type === 'ConditionalExpression') [arg.consequent, arg.alternate].forEach(collect);
        if (arg?.type === 'LogicalExpression') collect(arg.right);
      };
      if (name === 't') collect(node.arguments[0]);
    }
    const parent = parents.at(-1);
    if (parent?.type === 'JSXAttribute' && /^(className|d|viewBox|style|content|sizes|rel)$/.test(parent.name.name)) return false;
    if (node.type === 'JSXText') texts.written.add(node.value.replace(/\s+/g, ' ').trim());
    if (node.type === 'StringLiteral') texts.written.add(node.value);
    return true;
  });
  return texts;
}

const isSentence = (text) => /^[A-Z{][\p{L}{}'’]*,?[ ].*\p{L}/u.test(text) && !/[;<>="]|https?:/.test(text);
const isServerMessage = (text) => /^[A-Z][^;<>=]* [^;<>=]*\.$/.test(text) && !/["`]/.test(text);

const known = (code, text) => books[code].lines[text] !== undefined || books[code].patterns.some(([pattern]) => pattern.test(text));

function missing(texts) {
  return texts.filter((text) => text && !NOT_TEXT.includes(text)).flatMap((text) => {
    const without = OTHER.filter((code) => !known(code, text));
    return without.length ? [`${without.join(', ')}: ${text}`] : [];
  });
}

const client = filesIn('client/src', /\.jsx?$/).map((file) => [path.relative(root, file), textsIn(readFileSync(file, 'utf8'))]);

test('every text on the pages is translated', () => {
  assert.ok(client.length > 60);
  const found = client.flatMap(([file, { asked, written }]) => missing([...new Set([...asked, ...[...written].filter(isSentence)])]).map((line) => `${file}  ${line}`));
  assert.deepEqual(found, []);
});

test('every game in the list is translated', () => {
  assert.deepEqual(missing(GAMES.flatMap((game) => [game.name, game.text, game.players, ...game.howTo]).filter((text) => text !== 'Hokm')), []);
});

test('every message the server sends is translated', () => {
  const quiet = /(seo|privacy|testing|memory-db|migrate)\.js$|\.test\.js$/;
  const found = filesIn('server', /\.js$/).filter((file) => !quiet.test(file)).flatMap((file) => {
    const { written } = textsIn(readFileSync(file, 'utf8'));
    return missing([...written].filter(isServerMessage)).map((line) => `${path.relative(root, file)}  ${line}`);
  });
  assert.deepEqual(found, []);
});

test('all languages have the same texts with the same gaps', () => {
  const gaps = (text) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join(' ');
  const all = [...new Set(OTHER.flatMap((code) => Object.keys(books[code].lines)))];
  const found = all.flatMap((text) => OTHER.flatMap((code) => {
    const line = books[code].lines[text];
    if (line === undefined) return [`${code} has no: ${text}`];
    const lost = gaps(text).split(' ').filter((gap) => gap && !line.includes(gap));
    return !line.trim() || lost.length ? [`${code} lost ${lost.join(' ') || 'the text'}: ${text}`] : [];
  }));
  assert.deepEqual(found, []);
  for (const code of OTHER) assert.equal(books[code].patterns.length, books[OTHER[0]].patterns.length, code);
});

test('the check sees texts that skip the translation', () => {
  const { asked, written } = textsIn("const A = ['Take a card now']; export const B = () => <p className=\"Some class\">Plain words here {t(on ? 'Yes' : 'No')}</p>;");
  assert.deepEqual([...asked], ['Yes', 'No']);
  assert.deepEqual([...written].filter(isSentence), ['Take a card now', 'Plain words here']);
});
