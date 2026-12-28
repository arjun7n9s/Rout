// Calls the compiled library, not the VM. Both example consumers keep the
// immutable input bytes with the token tape; no page code is executed.
import assert from 'node:assert/strict';
import path from 'node:path';
import koffi from 'koffi';

const folder = path.resolve(process.argv[2] ?? '.native/page');
koffi.load(path.join(folder, 'vcruntime140.dll'));
const library = koffi.load(path.join(folder, 'rout_page.dll'));
const scan = library.func('int64_t rout_page_v1(const uint8_t *html, size_t bytes, _Out_ uint32_t *rows, size_t words)');

function parse(html) {
  const source = Buffer.from(html);
  const n = Number(scan(source, source.length, null, 0));
  assert(n >= 0 && n <= source.length);
  const rows = new Uint32Array(n * 4);
  assert.equal(Number(scan(source, source.length, rows, rows.length)), n);
  return { source, rows };
}

function quote(page, row) {
  const [, , start, end] = page.rows.subarray(row * 4, row * 4 + 4);
  return { start, end, text: page.source.toString('utf8', start, end) };
}

// Independent oracle for the structural subset: append known tokens and count
// encoded bytes. Never use the scanner or its tag scanner to predict the rows.
const pieces = [
  [0, 0, '<!doctype html>'], [1, 5, '<main>'], [1, 14, '<H1>'],
  [3, 0, 'At the café'], [2, 14, '</h1>'], [0, 0, '<!-- note -->'],
  [1, 27, '<script>'], [0, 0, 'log("not an article")'], [2, 27, '</script>'],
  [1, 12, '<p title="a > b">'], [3, 0, '日本語: 2 < 3'], [2, 12, '</p>'], [2, 5, '</main>'],
];
const expected = [];
let offset = 0;
for (const [kind, tag, html] of pieces) {
  const end = offset + Buffer.byteLength(html);
  if (kind) expected.push(kind, tag, offset, end);
  offset = end;
}
const page = parse(pieces.map(([, , html]) => html).join(''));
assert.deepEqual([...page.rows], expected);
const reader = [];
for (let row = 0; row < page.rows.length / 4; row++) {
  if (page.rows[row * 4] === 3) reader.push({ row, text: quote(page, row).text });
}
assert.deepEqual(reader.map(({ text }) => text), ['At the café', '日本語: 2 < 3']);
// An agent's citation (row plus document snapshot) survives copying the page.
const snapshot = { source: Buffer.from(page.source), rows: page.rows.slice() };
const citation = quote(snapshot, reader[1].row);
assert.equal(citation.text, reader[1].text);
assert.equal(page.source.subarray(citation.start, citation.end).toString(), reader[1].text);
assert.equal(parse('').rows.length, 0);
assert.equal(parse('<div>'.repeat(20000)).rows.length, 80000);
console.log(`Reader: ${reader[1].text}\nCitation: UTF-8 bytes [${citation.start}, ${citation.end})`);
console.log('Passed native ABI, copied snapshot and 20,000 consecutive opening tags.');
