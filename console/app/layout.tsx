import type { Metadata, Viewport } from 'next';
import './globals.css';

const siteName = 'Bombyx Compute Console';
const title = 'Compute Console — Bombyx';
const description = 'Prepare inference batches, inspect results, and follow Bombyx compute orders.';
const images = [{ url: new URL('/og/console.png', process.env.NEXT_PUBLIC_HOME_URL || 'https://bombyx.network'), width: 1200, height: 630, alt: siteName }];

export const metadata: Metadata = {
  applicationName: siteName,
  appleWebApp: { title: siteName, capable: false },
  title,
  description,
  openGraph: { type: 'website', url: process.env.NEXT_PUBLIC_CONSOLE_URL || 'https://console.devnet.bombyx.network', siteName, title, description, images },
  twitter: { card: 'summary_large_image', title, description, images },
};
export const viewport: Viewport = { themeColor: "#0A0A0B" };

export default function Layout({children}:{children:React.ReactNode}) { return <html lang="en"><head><link rel="mask-icon" href="/icons/safari-pinned-tab.svg" color="#000000" /></head><body>{children}</body></html>; }
