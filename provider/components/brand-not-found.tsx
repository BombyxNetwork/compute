import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default function BrandNotFound({ embedded = false, language = 'en' }: { embedded?: boolean; language?: 'en' | 'zh' }) {
  const html = readFileSync(join(process.cwd(), 'public/404.html'), 'utf8');
  const css = html.match(/<style id="b404-style">([\s\S]*?)<\/style>/)?.[1];
  const body = html.match(/<!--b404-body-->([\s\S]*?)<!--\/b404-body-->/)?.[1];
  if (!css || !body) throw new Error('Invalid 404 page');
  return <div className={`b404-host${embedded ? ' b404-host--embedded' : ''}`} lang={language} role={embedded ? undefined : 'main'}>
    <style dangerouslySetInnerHTML={{ __html: css }} />
    <div dangerouslySetInnerHTML={{ __html: body }} />
  </div>;
}
