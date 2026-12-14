import { isProviderAddress } from '../../../lib/address.mjs';
const paths = { identity: '/v1/identity', stats: '/v1/provider/stats', providers: '/v1/providers' } as const;
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  const resource = new URL(request.url).searchParams.get('resource') ?? 'identity';
  const mined = resource === 'mined';
  if (!mined && !Object.hasOwn(paths, resource)) return Response.json({ error: 'Unknown status resource.' }, { status: 400, headers });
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
