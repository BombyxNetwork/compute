import { isProviderAddress } from '../../../lib/address.mjs';
import { exactJSON } from '@/lib/pool';

export async function GET(request: Request) {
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
  async function read(path: string) {
    const response = await fetch(new URL(path, base), {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)});
    const value = exactJSON(await response.text());
    if (!response.ok) throw new Error(`Pool returned HTTP ${response.status}: ${value.error ?? 'request failed'}`);
    return value;
  }
  try {
    const [info, stats, blocks, payouts, miner] = await Promise.all([
      read('/v1/info'), read('/v1/stats'),
      read(`/v1/blocks?limit=${limit}${blocksBefore === null ? '' : `&before=${blocksBefore}`}`),
      read(`/v1/payouts?limit=${limit}${payoutsBefore === null ? '' : `&before=${payoutsBefore}`}`),
      address ? read(`/v1/miner/${encodeURIComponent(address)}`) : Promise.resolve(null),
    ]);
    return Response.json({info, stats, blocks, payouts, miner, checkedAt: new Date().toISOString()}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return Response.json({error: error instanceof Error && error.message.startsWith('Pool returned') ? error.message : 'Could not read the configured local pool JSON API. Check its public HTTP endpoint.'}, {status: 502});
  }
}
