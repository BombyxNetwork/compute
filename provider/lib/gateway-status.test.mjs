import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInThisContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformSync } from 'next/dist/build/swc/index.js';
import * as pool from './pool.ts';
import * as status from './status.ts';

const require = createRequire(import.meta.url);
const filename = new URL('../components/gateway-status.tsx', import.meta.url).pathname;
const { code } = transformSync(readFileSync(filename, 'utf8'), {
  filename,
  jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' },
  module: { type: 'commonjs' },
});

async function renderStatus(t, indexResponse) {
  const state = [];
  let cursor = 0;
  let effect;
  const imports = {
    '@/lib/pool': pool,
    '@/lib/status': status,
    react: { ...React, useEffect: callback => { effect = callback; }, useState: initial => {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    } },
  };
  const module = { exports: {} };
  runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })(id => imports[id] ?? require(id), module, module.exports);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    const resource = new URL(url, 'http://localhost').searchParams.get('resource');
    const responses = {
      identity: '{"provider":"provider/address","gateway":"gateway-fixture","network":"devnet"}',
      stats: '{"orders":3,"truncated":false,"receipted":9007199254740993,"executing":0,"awaiting_acceptance":0,"disputed":0,"pouw":9007199254740995}',
      providers: '[{"provider":"provider/address","workers":1,"idle":0,"queued":0,"last_seen":0}]',
    };
    if (resource === 'mined') return indexResponse;
    assert.ok(Object.hasOwn(responses, resource));
    return new Response(responses[resource]);
  });
  module.exports.GatewayStatus({ refresh: 0 });
  const cleanup = effect();
  await new Promise(resolve => setImmediate(resolve));
  cursor = 0;
  const html = renderToStaticMarkup(module.exports.GatewayStatus({ refresh: 0 }));
  cleanup();
  assert.ok(calls.includes('/api/status?resource=mined&address=provider%2Faddress'));
  return html;
}

test('index success displays exact lifetime amount and block count alongside current income', async t => {
  const html = await renderStatus(t, new Response('{"mined_atoms":"18446744073709551615","mined_bomx":"184467440737.09551615","mined_blocks":1234}'));
  assert.match(html, /<small>Lifetime mined<\/small>/);
  assert.match(html, /184,467,440,737\.09551615 BOMX/);
  assert.match(html, /1234 blocks mined/);
  assert.ok(html.includes('<small>Unspent</small><strong>90,071,992.54740995 BOMX</strong><small>9007199254740995 atoms</small>'));
  assert.match(html, /90,071,992\.54740993 BOMX/);
});

test('index failure displays unavailable and its reason while other status data remains visible', async t => {
  const html = await renderStatus(t, new Response('{"error":"index rebuilding"}', { status: 503 }));
  assert.match(html, /Lifetime mined<\/small><strong>unavailable<\/strong><small>HTTP 503: index rebuilding/);
  assert.ok(html.includes('<small>Unspent</small><strong>90,071,992.54740995 BOMX</strong><small>9007199254740995 atoms</small>'));
  assert.match(html, /90,071,992\.54740993 BOMX/);
  assert.match(html, /Online providers/);
  assert.match(html, /provider\/address/);
  assert.doesNotMatch(html, /Provider status unavailable/);
});
