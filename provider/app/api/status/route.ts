import { isIP } from 'node:net';
import { isProviderAddress } from '../../../lib/address.mjs';
const paths = { identity: '/v1/identity', stats: '/v1/provider/stats', providers: '/v1/providers' } as const;
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 60;
const RATE_MAP_CAP = 4_096;
const hits = new Map<string, number[]>();

function normalizeIp(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const kind = isIP(s);
  if (kind === 4) return s;
  if (kind !== 6) return null;
  const lower = s.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const v4 = lower.slice(7);
    if (isIP(v4) === 4) return v4;
  }
  const [l, r] = lower.split('::');
  const left = l ? l.split(':') : [];
  const right = r !== undefined ? (r ? r.split(':') : []) : [];
  const fill = r !== undefined ? 8 - left.length - right.length : 0;
  if (fill < 0 || (r === undefined && left.length !== 8)) return lower;
  const groups = [...left, ...Array(fill).fill('0'), ...right].map((g) => parseInt(g || '0', 16).toString(16));
  return groups.slice(0, 4).join(':') + '::/64';
}

function clientIp(request: Request): { key: string; raw: string | null } {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const raw = trustProxy ? request.headers.get('x-bombyx-ip')?.trim() || null : null;
  const norm = normalizeIp(raw);
  return { key: norm ?? 'local', raw: norm ? raw : null };
}

function allowRate(ip: string): boolean {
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
  const { key, raw: forwardedIp } = clientIp(request);
  if (!allowRate(key)) return Response.json({ error: 'Too many requests.' }, { status: 429, headers });
  const resource = new URL(request.url).searchParams.get('resource') ?? 'identity';
  const mined = resource === 'mined';
  if (!mined && !Object.hasOwn(paths, resource)) return Response.json({ error: 'Unknown status resource.' }, { status: 400, headers });
  let hostname = '';
  try { hostname = new URL('http://' + (request.headers.get('host') ?? '')).hostname.toLowerCase(); } catch {}
  const isLoopbackHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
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
    const upstreamHeaders: Record<string, string> = mined ? {} : { Authorization: `Bearer ${token}` };
    if (mined && forwardedIp) upstreamHeaders['X-Bombyx-IP'] = forwardedIp;
    const upstream = await fetch(new URL(path, base), {
      headers: upstreamHeaders, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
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
