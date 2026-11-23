const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'robrun_planner.html'), 'utf8');
const dataText = html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
const data = JSON.parse(dataText);

test('Collection keeps every source set and exposes progress-first controls', () => {
  const sets = data.coll.flatMap(tier => tier.sets);
  assert.equal(sets.length, 34);
  assert.match(html, /id="cstatus"/);
  assert.match(html, /value="missing"/);
  assert.match(html, /value="ready"/);
  assert.match(html, /id="cclear"/);
  assert.match(html, /class="coll-progress"/);
  assert.match(html, /รายการที่ต้องหา/);
});

test('Collection UI script remains syntactically valid', () => {
  const appScript = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/)?.[1];
  assert.ok(appScript, 'planner application script not found');
  assert.doesNotThrow(() => new vm.Script(appScript));
});

test('Live scanner keeps its presentation focused on the annotated preview', () => {
  assert.match(html, /id="livemini"[^>]*aria-label=/);
  assert.doesNotMatch(html, /id="livesum"/);
  assert.doesNotMatch(html, /id="livelist"/);
  assert.match(html, /if \(!live\) \$\('#scanout'\)\.hidden = false; else \$\('#scanout'\)\.hidden = true/);
});

test('Live preview keeps the annotated green, red, and yellow scan marks until the screen changes', () => {
  assert.match(html, /annotated: null/);
  assert.match(html, /if \(dScan >= 0\.002\) LIVE\.annotated = null/);
  assert.match(html, /livePreview\(LIVE\.annotated \|\| src, w, h\)/);
  assert.match(html, /LIVE\.annotated = drawScan\.cv; livePreview\(LIVE\.annotated, w, h\)/);
});
