import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../app/api/client/[...path]/route.ts';

test('client proxy uses browser Host for strict same-origin checks despite Next internal hostname', async () => {
  const originalFetch = globalThis.fetch;
  const originalUpstream = process.env.CLIENT_API_URL;
  process.env.CLIENT_API_URL = 'http://127.0.0.1:18900';
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({data: []}); };
  const request = (origin, authorization = 'Bearer unit-test-key') => new Request('http://localhost:4006/api/client/files', {
    method:'POST', headers:{host:'127.0.0.1:4006', ...(origin ? {origin} : {}), ...(authorization ? {authorization} : {})}, body:'{}',
  });
  const ctx = {params:Promise.resolve({path:['files']})};
  try {
    assert.equal((await POST(request('http://127.0.0.1:4006'),ctx)).status,200);
    assert.equal(calls,1);
    for(const origin of [undefined,'null','http://evil.example','http://127.0.0.1:4007','https://127.0.0.1:4006','http://localhost:4006'])
      assert.equal((await POST(request(origin),ctx)).status,403);
    assert.equal((await POST(request('http://127.0.0.1:4006',''),ctx)).status,401);
    assert.equal(calls,1);
  } finally {
    globalThis.fetch=originalFetch;
    if(originalUpstream === undefined) delete process.env.CLIENT_API_URL; else process.env.CLIENT_API_URL=originalUpstream;
  }
});
