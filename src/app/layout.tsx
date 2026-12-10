import { BRAND } from '../../shared/brand';
import type {Metadata} from 'next';import Link from 'next/link';import Header from '@/components/Header';import './globals.css';
import '../../shared/theme.css';
import './legacy-controls.css';
export const metadata:Metadata={metadataBase:new URL(process.env.NEXT_PUBLIC_SITE_URL||'http://localhost:3000'),title:{default:`${BRAND.name} · ${BRAND.tagline}`,template:`%s | ${BRAND.name}`},description:BRAND.description,openGraph:{title:BRAND.name,description:BRAND.tagline,type:'website'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><a className="skip-link" href="#main">Skip to content</a><Header/><main id="main">{children}</main><footer><div className="footer-top"><Link href="/" className="brand">{BRAND.name}</Link></div><div className="footer-bottom"><span>Independent NYC housing research</span><nav aria-label="Footer"><Link href="/methodology">Methodology</Link><Link href="/saved">Saved</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/disclaimer">Disclaimer</Link></nav></div></footer></body></html>;}
