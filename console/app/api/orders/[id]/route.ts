import { isIP } from 'node:net';

const hash = /^[0-9a-f]{96}$/i;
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

function allowRate(key: string): boolean {
  const now = Date.now();
  if (!hits.has(key) && hits.size >= RATE_MAP_CAP) {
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
  const recent = (hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export async function GET(request: Request, { params }: { params: Promise<{id:string}> }) {
 const { key, raw } = clientIp(request);
 if (!allowRate(key)) return Response.json({error:'Too many lookups. Wait a minute before trying again.'},{status:429});
 const {id} = await params;
 if (!hash.test(id)) return Response.json({error:'Enter a 96-character order ID.'},{status:400});
 const endpoint = process.env.EXPLORER_API_URL || process.env.NEXT_PUBLIC_EXPLORER_API || 'https://explorer-api.devnet.bombyx.network';
 try {
  const headers: Record<string, string> = {};
  if (raw) headers['X-Bombyx-IP'] = raw;
  const response = await fetch(`${endpoint.replace(/\/$/,'')}/api/order/${id}`,{headers,cache:'no-store',signal:AbortSignal.timeout(6000),redirect:'error'});
  if (response.status === 429) return Response.json({error:'Too many lookups. Wait a minute before trying again.'},{status:429});
  if (!response.ok) return Response.json({error:response.status === 404 ? 'This order was not found by the indexer.' : 'The indexer could not read this order.'},{status:response.status === 404 ? 404 : 502});
  const order = await response.json();
  if (typeof order?.order_id !== 'string' || order.order_id.toLowerCase() !== id.toLowerCase() || typeof order.status !== 'string' ||
      !Array.isArray(order.events) || order.events.some((event: {txid?: string}) => typeof event?.txid !== 'string' || !hash.test(event.txid))) {
    return Response.json({error:'The indexer returned an invalid order or transaction ID.'},{status:502});
  }
  return Response.json(order);
 } catch { return Response.json({error:'The indexer is unavailable. Try looking up the order again.'},{status:503}); }
}
