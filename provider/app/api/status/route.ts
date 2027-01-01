import { isProviderAddress } from '../../../lib/address.mjs';
const paths = { identity: '/v1/identity', stats: '/v1/provider/stats', providers: '/v1/providers' } as const;
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 60;
const RATE_MAP_CAP = 4_096;
const hits = new Map<string, number[]>();

function allowRate(request: Request): boolean {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const raw = trustProxy ? request.headers.get('x-bombyx-ip')?.trim() : undefined;
  const ip = raw && /^[0-9a-fA-F:.]{3,45}$/.test(raw) ? raw : 'local';
  const now = Date.now();
  if (!hits.has(ip) && hits.size >= RATE_MAP_CAP) {
    for (const [k, ts] of hits) {
      if (ts.length === 0 || now - ts[ts.length - 1]! >= RATE_WINDOW_MS) hits.delete(k);
    }
    if (hits.size >= RATE_MAP_CAP) {
      let evict = Math.max(1, RATE_MAP_CAP >> 3);
      for (const k of hits.keys()) {
        hits.delete(k);
        if (--evict <= 0) break;
      }
    }
  }
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

export async function GET(request: Request) {
  if (!allowRate(request)) return Response.json({ error: 'Too many requests.' }, { status: 429, headers });
  const resource = new URL(request.url).searchParams.get('resource') ?? 'identity';
  const mined = resource === 'mined';
  if (!mined && !Object.hasOwn(paths, resource)) return Response.json({ error: 'Unknown status resource.' }, { status: 400, headers });
  const host = (request.headers.get('host') ?? '').split(':')[0]?.toLowerCase() ?? '';
  const isLoopbackHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (!mined && (!isLoopbackHost || request.headers.has('x-bombyx-ip') || request.headers.has('x-forwarded-for'))) {
    return Response.json({ error: 'Local provider status is restricted to direct loopback access.' }, { status: 403, headers });
  }
  const address = new URL(request.url).searchParams.get('address');
  if (mined && !isProviderAddress(address ?? '')) return Response.json({ error: 'Missing or invalid provider address.' }, { status: 400, headers });
  const configured = mined ? process.env.EXPLORER_API_URL ?? 'http://127.0.0.1:8094' : process.env.PROVIDER_STATUS_URL;
  const token = process.env.PROVIDER_STATUS_TOKEN?.trim();
  if (!mined && (!configured || !token)) return Response.json({ configured: false }, { headers });
  let base: URL;
  try { base = new URL(configured!); }
  catch { return Response.json({ error: `${mined ? 'EXPLORER_API_URL' : 'PROVIDER_STATUS_URL'} is invalid.` }, { status: 503, headers }); }
  if (mined && (!['http:', 'https:'].includes(base.protocol) || base.username || base.password)) {
    return Response.json({ error: 'EXPLORER_API_URL must use an HTTP or HTTPS endpoint without credentials.' }, { status: 503, headers });
  }
  if (!mined && (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password)) {
    return Response.json({ error: 'PROVIDER_STATUS_URL must use a loopback HTTP endpoint.' }, { status: 503, headers });
  }
  try {
    const path = mined ? `/api/address/${encodeURIComponent(address!)}` : paths[resource as keyof typeof paths];
    const upstream = await fetch(new URL(path, base), {
      headers: mined ? {} : { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const body = await upstream.arrayBuffer();
    if (!upstream.ok) {
      const text = new TextDecoder().decode(body);
      try {
        const error = JSON.parse(text);
        if (typeof error?.error === 'string') return new Response(body, { status: upstream.status, headers });
      } catch {}
      return Response.json({ error: text || `Status proxy returned HTTP ${upstream.status}.` }, { status: upstream.status, headers });
    }
    return new Response(body, { status: upstream.status, headers });
  } catch {
    return Response.json({ error: mined ? 'Could not reach the explorer index API.' : 'Could not reach the local provider status proxy.' }, { status: 502, headers });
  }
}
