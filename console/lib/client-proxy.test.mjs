import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atomsToBomx } from './client.ts';
import { GET, POST } from '../app/api/client/[...path]/route.ts';

const context = path => ({ params: Promise.resolve({ path: path.split('/') }) });
const origin = 'http://localhost:3006';
const request = (path, init = {}) => new Request(`${origin}/api/client/${path}`, {...init, headers:{Host:new URL(origin).host,...init.headers}});

test('client proxy requires per-request Bearer auth and same-origin writes', async () => {
  assert.equal((await GET(request('billing'), context('billing'))).status, 401);
  assert.equal((await POST(request('batches', { method: 'POST', headers: { Authorization: 'Bearer fixture-key', Origin: 'http://other.invalid' } }), context('batches'))).status, 403);
  assert.equal((await GET(request('other'), context('other'))).status, 404);
});

test('client proxy forwards multipart bytes, exact atom strings, and allowlisted pagination', async () => {
  const originalFetch = globalThis.fetch;
  const originalBase = process.env.CLIENT_API_URL;
  process.env.CLIENT_API_URL = 'http://127.0.0.1:18090';
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response('{"max_price":"900719925474099312345"}', { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const body = '--fixture\r\nopaque file bytes\r\n--fixture--';
    const response = await POST(request('files', { method: 'POST', headers: { Authorization: 'Bearer fixture-key', Origin: origin, 'Content-Type': 'multipart/form-data; boundary=fixture' }, body }), context('files'));
    assert.equal((await response.json()).max_price, '900719925474099312345');
    assert.equal(calls[0].url, 'http://127.0.0.1:18090/v1/files');
    assert.equal(calls[0].init.headers.get('authorization'), 'Bearer fixture-key');
    assert.equal(calls[0].init.headers.get('content-type'), 'multipart/form-data; boundary=fixture');
    assert.equal(new TextDecoder().decode(calls[0].init.body), body);
    assert.equal(calls[0].init.redirect, 'error');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    await GET(request('batches?limit=20&after=batch-1&target=http://other.invalid', { headers: { Authorization: 'Bearer fixture-key' } }), context('batches'));
    assert.equal(calls[1].url, 'http://127.0.0.1:18090/v1/batches?limit=20&after=batch-1');
    process.env.CLIENT_API_URL = 'http://other.invalid';
    assert.equal((await GET(request('billing', { headers: { Authorization: 'Bearer fixture-key' } }), context('billing'))).status, 503);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBase === undefined) delete process.env.CLIENT_API_URL;
    else process.env.CLIENT_API_URL = originalBase;
  }
});

test('client proxy preserves download bytes and upstream authentication errors', async () => {
  const previous = process.env.CLIENT_API_URL;
  process.env.CLIENT_API_URL = 'http://localhost:8090';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array([0, 255, 10]), { headers: { 'Content-Type': 'application/octet-stream' } });
  try {
    const response = await GET(request('files/file-1/content', { headers: { Authorization: 'Bearer fixture-key' } }), context('files/file-1/content'));
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([0, 255, 10]));
    globalThis.fetch = async () => Response.json({ error: { message: 'Invalid key' } }, { status: 401 });
    assert.equal((await GET(request('billing', { headers: { Authorization: 'Bearer fixture-key' } }), context('billing'))).status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.CLIENT_API_URL;
    else process.env.CLIENT_API_URL = previous;
  }
});

test('reviewed quote becomes an exact BOMX spending cap without floating point', () => {
  assert.equal(atomsToBomx('0'), '0.00000000');
  assert.equal(atomsToBomx('1'), '0.00000001');
  assert.equal(atomsToBomx('900719925474099312345'), '9007199254740.99312345');
  assert.throws(() => atomsToBomx('1.1'));
});

test('hosted mode leaves the server proxy disabled', async t => {
  const previous = process.env.CLIENT_API_URL;
  delete process.env.CLIENT_API_URL;
  const read = t.mock.method(globalThis, 'fetch', () => Response.json({}));
  try {
    assert.equal((await GET(request('billing', { headers: { Authorization: 'Bearer fixture-key' } }), context('billing'))).status, 503);
    assert.equal(read.mock.callCount(), 0);
  } finally {
    if (previous !== undefined) process.env.CLIENT_API_URL = previous;
  }
});
