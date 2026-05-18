import './globals.css';
import type { Metadata } from 'next';
import { Instrument_Serif, JetBrains_Mono, Inter } from 'next/font/google';
import Sidebar from '@/components/Sidebar';
import { ToastProvider } from '@/components/Toast';

const instrument = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-instrument',
  display: 'swap',
});
const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains',
  display: 'swap',
});
// Geist isn't on next/font yet; use Inter as a close substitute.
const sans = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-geist',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'PLG · Meta Ads',
  description: 'Pacific Lead Group — Meta Ads ops',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${instrument.variable} ${sans.variable} ${jetbrains.variable}`}>
      <body>
        <ToastProvider>
          <div className="app">
            <Sidebar />
            <div className="main-col">
              {children}
            </div>
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
