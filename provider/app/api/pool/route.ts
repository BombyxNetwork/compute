import { isIP } from 'node:net';
import { isProviderAddress } from '../../../lib/address.mjs';
import { exactJSON } from '@/lib/pool';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
const RATE_MAP_CAP = 4_096;
const hits = new Map<string, number[]>();
const GLOBAL_CACHE_TTL_MS = 3_000;
const globalCache = new Map<string, { at: number; value: unknown }>();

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

function allowRate(request: Request): boolean {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const ip = (trustProxy ? normalizeIp(request.headers.get('x-bombyx-ip')) : null) || 'local';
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
  if (!allowRate(request)) return Response.json({error: 'Too many requests.'}, {status: 429});
  if (process.env.ALLOW_PUBLIC_POOL_PROXY !== 'true' && (request.headers.has('x-bombyx-ip') || request.headers.has('x-forwarded-for'))) {
    return Response.json({error: 'Local pool reader is restricted to direct loopback access.'}, {status: 403});
  }
  const configured = process.env.BOMBYX_POOL_HTTP_URL;
  if (!configured) return Response.json({error: 'No local pool reader configured. Open Connection to set up a local reader.'}, {status: 503});
  let base: URL;
  try { base = new URL(configured); }
  catch { return Response.json({error: 'The configured pool URL is invalid.'}, {status: 503}); }
  if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password) {
    return Response.json({error: 'This reader supports only an explicitly configured loopback HTTP endpoint.'}, {status: 503});
  }
  const params = new URL(request.url).searchParams;
  const address = params.get('address') ?? '';
  if (address && !isProviderAddress(address)) return Response.json({error: 'Enter a Bombyx address or 64 hexadecimal characters.'}, {status: 400});
  const limit = params.get('limit') ?? '20';
  const blocksBefore = params.get('blocks_before');
  const payoutsBefore = params.get('payouts_before');
  if (!/^\d+$/.test(limit) || BigInt(limit) < BigInt(1) || BigInt(limit) > BigInt(100) || [blocksBefore, payoutsBefore].some(value => value !== null && !/^\d+$/.test(value))) {
    return Response.json({error: 'limit must be 1–100; before cursors must be nonnegative decimal integers.'}, {status: 400});
  }
  async function read(path: string, cacheable = false) {
    const now = Date.now();
    if (cacheable) {
      const hit = globalCache.get(path);
      if (hit && now - hit.at < GLOBAL_CACHE_TTL_MS) return hit.value;
    }
    const response = await fetch(new URL(path, base), {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)});
    const value = exactJSON(await response.text());
    if (!response.ok) throw new Error(`Pool returned HTTP ${response.status}: ${value.error ?? 'request failed'}`);
    if (cacheable) {
      if (globalCache.size >= 128) globalCache.clear();
      globalCache.set(path, { at: now, value });
    }
    return value;
  }
  try {
    const [info, stats, blocks, payouts, miner] = await Promise.all([
      read('/v1/info', true), read('/v1/stats', true),
      read(`/v1/blocks?limit=${limit}${blocksBefore === null ? '' : `&before=${blocksBefore}`}`, true),
      read(`/v1/payouts?limit=${limit}${payoutsBefore === null ? '' : `&before=${payoutsBefore}`}`, true),
      address ? read(`/v1/miner/${encodeURIComponent(address)}`, false) : Promise.resolve(null),
    ]);
    return Response.json({info, stats, blocks, payouts, miner, checkedAt: new Date().toISOString()}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return Response.json({error: error instanceof Error && error.message.startsWith('Pool returned') ? error.message : 'Could not read the configured local pool JSON API. Check its public HTTP endpoint.'}, {status: 502});
  }
}
