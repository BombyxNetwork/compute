import { clientPath, loopbackOrigin } from '../../../../lib/bridge.mjs';

const MAX_POST_BYTES = 16 << 20;
const ALLOWED_RESPONSE_TYPES = new Set([
  'application/json',
  'text/event-stream',
  'text/plain',
  'application/octet-stream',
  'application/x-ndjson',
]);

function safeResponseContentType(raw: string | null): string {
  if (!raw) return 'application/json';
  const base = raw.split(';', 1)[0].trim().toLowerCase();
  return ALLOWED_RESPONSE_TYPES.has(base) ? raw : 'application/octet-stream';
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null> {
  const lenHeader = request.headers.get('content-length');
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (!Number.isFinite(declared) || declared < 0 || declared > MAX_POST_BYTES) return null;
  }
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_POST_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const path = clientPath(request.method, (await context.params).path.join('/'), new URL(request.url).searchParams);
  if (!path) return Response.json({ error: { message: 'Unsupported client API route.' } }, { status: 404 });
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ') || !authorization.slice(7).trim()) return Response.json({ error: { message: 'Enter your local client API key.' } }, { status: 401 });
  if (request.method === 'POST' && request.headers.get('origin') !== `${new URL(request.url).protocol}//${request.headers.get('host')}`) return Response.json({ error: { message: 'Same-origin requests are required.' } }, { status: 403 });
  try {
    const base = loopbackOrigin(process.env.CLIENT_API_URL || '');
    if (!base) {
      return Response.json({ error: { message: 'CLIENT_API_URL must point to the local loopback client bridge.' } }, { status: 503 });
    }
    const upstream = new URL(`/v1/${path}`, base);
    const headers = new Headers({ authorization });
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('content-type', contentType);
    let body: Uint8Array | undefined;
    if (request.method === 'POST') {
      const read = await readBoundedBody(request);
      if (read === null) {
        return Response.json({ error: { message: `Request body exceeds ${MAX_POST_BYTES} bytes.` } }, { status: 413 });
      }
      body = read;
    }
    const response = await fetch(upstream, { method: request.method, headers, body: body ? Buffer.from(body) : undefined, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60000) });
    return new Response(response.body, { status: response.status, headers: { 'Content-Type': safeResponseContentType(response.headers.get('content-type')), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return Response.json({ error: { message: 'The local client bridge is unavailable or timed out. Refresh the batch list before retrying a submission.' } }, { status: 503 });
  }
}
export const GET = proxy;
export const POST = proxy;
