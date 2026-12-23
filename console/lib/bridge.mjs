const routes = {
  GET: /^(models(?:\/[A-Za-z0-9._-]+)?|files(?:\/[A-Za-z0-9_-]+(?:\/content)?)?|batches(?:\/[A-Za-z0-9_-]+(?:\/review(?:\/content)?)?)?|billing)$/,
  POST: /^(files|quotes|orders\/[A-Za-z0-9_-]+\/close|batches(?:\/[A-Za-z0-9_-]+\/(?:cancel|accept|dispute))?)$/,
};
export function clientPath(method, path, query) {
  if (path.split('/').some(part => part === '.' || part === '..') || !Object.hasOwn(routes, method) || !routes[method].test(path)) return null;
  const allowed = new URLSearchParams();
  for (const key of ['limit', 'after']) if (query.has(key)) allowed.set(key, query.get(key));
  return allowed.size ? `${path}?${allowed}` : path;
}

export function loopbackOrigin(value) {
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  return url.origin;
}
