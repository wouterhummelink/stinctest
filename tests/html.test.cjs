const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const htmlIds = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);

test('inline JavaScript parses successfully', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script, 'Expected one inline script');
  assert.doesNotThrow(() => new vm.Script(script[1]));
});

test('HTML IDs are unique', () => {
  assert.equal(new Set(htmlIds).size, htmlIds.length);
});

test('document metadata supports the standalone game', () => {
  assert.match(html, /<html lang="nl">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<title>StarFleet \/\/ Warp Core<\/title>/);
});

test('tabs and panels reference existing elements', () => {
  for (const match of html.matchAll(/\baria-controls="([^"]+)"/g)) {
    assert.ok(htmlIds.includes(match[1]), `Missing tab panel: ${match[1]}`);
  }
  for (const match of html.matchAll(/\baria-labelledby="([^"]+)"/g)) {
    assert.ok(htmlIds.includes(match[1]), `Missing accessible label: ${match[1]}`);
  }
});

test('every cached DOM ID exists in the HTML', () => {
  const idsBlock = html.match(/const ids = \[([\s\S]*?)\];/);
  assert.ok(idsBlock, 'Missing cacheDom ID list');
  const requiredIds = [...idsBlock[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.ok(requiredIds.length > 0);
  for (const id of requiredIds) {
    assert.ok(htmlIds.includes(id), `Missing cached element: ${id}`);
  }
});

test('dynamic card templates retain their required hooks', () => {
  for (const hook of ['data-buy-upgrade', 'data-hire-crew', 'data-start-mission', 'data-achievement-state']) {
    assert.ok(html.includes(hook), `Missing dynamic card hook: ${hook}`);
  }
});

test('game is self-contained and contains no secret-like material', () => {
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|<iframe[^>]+src=/i);
  assert.doesNotMatch(html, /ghp_|github_pat_|AKIA|BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/);
  assert.doesNotMatch(html, /__GAME_SCRIPT__/);
});
