import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata: Metadata = {
  applicationName: "Bombyx Compute Console",
  appleWebApp: { title: "Bombyx Compute Console", capable: false },
 title: 'Compute Console — Bombyx', description: 'Prepare inference batches, inspect results, and follow Bombyx compute orders.' };
export const viewport: Viewport = { themeColor: "#0A0A0B" };

export default function Layout({children}:{children:React.ReactNode}) { return <html lang="en"><head><link rel="mask-icon" href="/icons/safari-pinned-tab.svg" color="#000000" /></head><body>{children}</body></html>; }
