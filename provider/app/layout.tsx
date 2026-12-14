import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata:Metadata={
  applicationName: "Bombyx Provider",
  appleWebApp: { title: "Bombyx Provider", capable: false },
title:'Provider workspace — Bombyx',description:'Observe pool rewards and prepare useful computation with Bombyx.'};
export const viewport: Viewport = { themeColor: "#0A0A0B" };

export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><head><link rel="mask-icon" href="/icons/safari-pinned-tab.svg" color="#000000" /></head><body>{children}</body></html>}
