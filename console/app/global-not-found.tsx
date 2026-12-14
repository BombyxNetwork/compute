import type { Metadata } from 'next';
import BrandNotFound from '../components/brand-not-found';

export const metadata: Metadata = {
  title: '404 — Bombyx',
  robots: { index: false, follow: false },
  icons: { icon: '/icons/android-chrome-192x192.png' },
};

export default function GlobalNotFound() {
  return <html lang="en"><body className="b404-document"><BrandNotFound /></body></html>;
}
