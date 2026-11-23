const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'robrun_planner.html'), 'utf8');
const imageIds = [...new Set([...html.matchAll(/"img":"img\/([^"\\]+)\.webp"/g)].map(match => match[1]))];

test('every item image rendered from planner data exists locally', () => {
  assert.ok(imageIds.length > 0, 'planner data did not contain item image references');
  const missing = imageIds.filter(id => {
    const file = path.join(root, 'img', `${id}.webp`);
    return !fs.existsSync(file) || fs.statSync(file).size === 0;
  });
  assert.deepEqual(missing, []);
});
