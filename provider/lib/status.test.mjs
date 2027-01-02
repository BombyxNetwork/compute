import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { GET } from '../app/api/status/route.ts';
import { exactJSON, amount, demoAddress } from './pool.ts';
import { lastSeen } from './status.ts';

const request = resource => new Request(`http://localhost:3007/api/status?resource=${resource}`, { headers: { Host: 'localhost:3007', Authorization: 'Bearer browser-token' } });
async function withProxy(run) {
  const previous = { fetch: globalThis.fetch, url: process.env.PROVIDER_STATUS_URL, token: process.env.PROVIDER_STATUS_TOKEN, explorer: process.env.EXPLORER_API_URL };
  process.env.PROVIDER_STATUS_URL = 'http://127.0.0.1:23126';
  process.env.PROVIDER_STATUS_TOKEN = 'server-fixture-token\n';
  try { await run(); }
  finally {
    globalThis.fetch = previous.fetch;
    for (const [key, value] of [['PROVIDER_STATUS_URL', previous.url], ['PROVIDER_STATUS_TOKEN', previous.token], ['EXPLORER_API_URL', previous.explorer]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test('all three read-only resources use the server token and retain response bytes', async () => withProxy(async () => {
  const bytes = '{ "receipted": 9007199254740993, "pouw": 18446744073709551615 }';
  const paths = ['/v1/identity', '/v1/provider/stats', '/v1/providers'];
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `http://127.0.0.1:23126${paths[calls++]}`);
    assert.equal(init.headers.Authorization, 'Bearer server-fixture-token');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    return new Response(bytes, { headers: { Authorization: 'Bearer server-fixture-token', 'Set-Cookie': 'secret=server-fixture-token' } });
  };
  for (const resource of ['identity', 'stats', 'providers']) {
    const response = await GET(request(resource));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), bytes);
    assert.equal(response.headers.get('authorization'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(calls, 3);
}));

test('status proxy preserves upstream errors and handles connection failure without exposing credentials', async () => withProxy(async () => {
  for (const status of [400, 401, 403, 404, 429, 500, 502]) {
    globalThis.fetch = async () => new Response('{"error":"gateway failure"}', { status });
    const response = await GET(request('stats'));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: 'gateway failure' });
  }
  globalThis.fetch = async () => new Response('unavailable', { status: 503 });
  const nonJSON = await GET(request('providers'));
  assert.equal(nonJSON.status, 503);
  assert.deepEqual(await nonJSON.json(), { error: 'unavailable' });
  globalThis.fetch = async () => { throw new Error('server-fixture-token'); };
  const unreachable = await GET(request('stats'));
  assert.equal(unreachable.status, 502);
  assert.ok(!(await unreachable.text()).includes('server-fixture-token'));
}));

test('missing configuration is a setup state; remote URLs and unlisted paths never fetch', async () => withProxy(async () => {
  globalThis.fetch = async () => assert.fail('must not contact upstream');
  delete process.env.PROVIDER_STATUS_TOKEN;
  let response = await GET(request('identity'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: false });
  process.env.PROVIDER_STATUS_TOKEN = 'server-fixture-token';
  delete process.env.PROVIDER_STATUS_URL;
  assert.deepEqual(await (await GET(request('identity'))).json(), { configured: false });
  for (const url of ['https://127.0.0.1:23126', 'http://example.com', 'http://127.0.0.1.example.com', 'http://user:password@localhost', 'invalid']) {
    process.env.PROVIDER_STATUS_URL = url;
    assert.equal((await GET(request('identity'))).status, 503);
  }
  process.env.PROVIDER_STATUS_URL = 'http://127.0.0.1:23126';
  for (const resource of ['constructor', 'toString', 'http://example.com', '../identity']) assert.equal((await GET(request(resource))).status, 400);
}));

test('numeric atom JSON values above 2^53 are parsed and formatted without precision loss', () => {
  const stats = exactJSON(String.raw`{"orders":10000,"truncated":true,"receipted":9007199254740993,"executing":0,"awaiting_acceptance":18446744073709551615,"disputed":1,"pouw":9007199254740995,"message":"escaped \"number\": 9007199254740993"}`);
  assert.equal(stats.receipted, '9007199254740993');
  assert.equal(stats.awaiting_acceptance, '18446744073709551615');
  assert.equal(stats.pouw, '9007199254740995');
  assert.equal(stats.orders, '10000');
  assert.equal(stats.truncated, true);
  assert.equal(amount(stats.receipted), '90,071,992.54740993');
  assert.equal(amount(stats.awaiting_acceptance), '184,467,440,737.09551615');
  assert.equal(amount(stats.disputed), '0.00000001');
  assert.equal(amount(stats.executing), '0.00000000');
  assert.equal(stats.message, 'escaped "number": 9007199254740993');
});

test('relative last_seen is based on exact Unix seconds', () => {
  assert.equal(lastSeen('100', 100000), 'Just now');
  assert.equal(lastSeen('100', 145000), '45 seconds ago');
  assert.equal(lastSeen('100', 220000), '2 minutes ago');
  assert.equal(lastSeen('100', 7300000), '2 hours ago');
});

test('client component never reads server credentials or supplies browser authorization', async () => {
  const source = await readFile(new URL('../components/gateway-status.tsx', import.meta.url), 'utf8');
  assert.ok(!source.includes('process.env.PROVIDER_STATUS_TOKEN'));
  assert.ok(!source.includes('Authorization'));
  assert.ok(!source.includes('localStorage'));
});

test('lifetime resource proxies the encoded address to the configured explorer without credentials or precision loss', async () => withProxy(async () => {
  const bytes = '{"mined_atoms":"18446744073709551615","mined_bomx":"184467440737.09551615","mined_blocks":9007199254740993}';
  for (const base of [undefined, 'https://index.example.test:8443']) {
    if (base === undefined) delete process.env.EXPLORER_API_URL; else process.env.EXPLORER_API_URL = base;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), `${base ?? 'http://127.0.0.1:8094'}/api/address/${demoAddress}`);
      assert.deepEqual(init.headers, {});
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      return new Response(bytes);
    };
    const response = await GET(request('mined&address=' + demoAddress));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), bytes);
  }
}));

test('lifetime resource reports upstream and connection errors independently of provider stats', async () => withProxy(async () => {
  delete process.env.EXPLORER_API_URL;
  globalThis.fetch = async url => String(url).includes('/api/address/')
    ? new Response('{"error":"index rebuilding"}', { status: 503 })
    : new Response('{"pouw":300000000}');
  const failed = await GET(request('mined&address=' + demoAddress));
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: 'index rebuilding' });
  assert.equal((await GET(request('stats'))).status, 200);
  globalThis.fetch = async () => { throw new Error('connection refused'); };
  const unreachable = await GET(request('mined&address=' + demoAddress));
  assert.equal(unreachable.status, 502);
  assert.deepEqual(await unreachable.json(), { error: 'Could not reach the explorer index API.' });
  globalThis.fetch = async () => assert.fail('must not contact upstream');
  assert.equal((await GET(request('mined'))).status, 400);
  for (const bad of ['a'.repeat(96), 'dbx1' + 'q'.repeat(83), 'tbx1' + 'q'.repeat(84), '..', 'provider%2Faddress', '..%2Fstats', 'a%20b']) assert.equal((await GET(request(`mined&address=${bad}`))).status, 400, bad);
  for (const base of ['invalid', 'file:///tmp/index', 'https://user:password@index.example.test']) {
    process.env.EXPLORER_API_URL = base;
    assert.equal((await GET(request('mined&address=' + demoAddress))).status, 503);
  }
}));

test('provider address inputs accept raw IDs and current addresses on all networks', async () => {
  const { isProviderAddress } = await import('./address.mjs');
  const { policies, invalid_text, uppercase_valid } = JSON.parse(await readFile(new URL('../../bombyx/chain/vectors/address.json', import.meta.url), 'utf8'));
  assert.ok(isProviderAddress(uppercase_valid));
  for (const { text, why } of invalid_text) assert.equal(isProviderAddress(text), false, why);
  for (const { address, text } of policies) {
    for (const value of [address, text.main, text.dev, text.test]) assert.ok(isProviderAddress(value));
  }
});
