import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/components/app-provider';
export const metadata: Metadata = { title: 'DealYaad AI — Never forget a customer', description: 'Your AI-powered sales memory co-pilot. Remember every customer, follow up with confidence, and close more deals.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body className="app-bg"><AppProvider>{children}</AppProvider></body></html>; }
