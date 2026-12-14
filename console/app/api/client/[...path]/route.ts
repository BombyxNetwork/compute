const routes: Record<string, RegExp> = {
  GET: /^(models(?:\/[A-Za-z0-9._-]+)?|files(?:\/[A-Za-z0-9_-]+(?:\/content)?)?|batches(?:\/[A-Za-z0-9_-]+(?:\/review(?:\/content)?)?)?|billing)$/,
  POST: /^(files|quotes|batches(?:\/[A-Za-z0-9_-]+\/(?:cancel|accept|dispute))?)$/,
};
async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const path = (await context.params).path.join('/');
  if (path.split('/').some(segment => segment === '.' || segment === '..') || !routes[request.method]?.test(path)) return Response.json({ error: { message: 'Unsupported client API route.' } }, { status: 404 });
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ') || !authorization.slice(7).trim()) return Response.json({ error: { message: 'Enter your local client API key.' } }, { status: 401 });
  if (request.method === 'POST' && request.headers.get('origin') !== `${new URL(request.url).protocol}//${request.headers.get('host')}`) return Response.json({ error: { message: 'Same-origin requests are required.' } }, { status: 403 });
  try {
    const base = new URL(process.env.CLIENT_API_URL || 'http://127.0.0.1:8090');
    if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname) || base.username || base.password) {
      return Response.json({ error: { message: 'CLIENT_API_URL must point to the local loopback client bridge.' } }, { status: 503 });
    }
    const upstream = new URL(`/v1/${path}`, base);
    const query = new URL(request.url).searchParams;
    for (const key of ['limit', 'after']) if (query.has(key)) upstream.searchParams.set(key, query.get(key)!);
    const headers = new Headers({ authorization });
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('content-type', contentType);
    const body = request.method === 'POST' ? await request.arrayBuffer() : undefined;
    const response = await fetch(upstream, { method: request.method, headers, body, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60000) });
    return new Response(response.body, { status: response.status, headers: { 'Content-Type': response.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return Response.json({ error: { message: 'The local client bridge is unavailable or timed out. Refresh the batch list before retrying a submission.' } }, { status: 503 });
  }
}
export const GET = proxy;
export const POST = proxy;
