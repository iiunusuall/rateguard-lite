import type { Metadata } from 'next';
import { Geist, Geist_Mono, Vazirmatn } from 'next/font/google';
import { QueryProvider } from '@/components/providers/query-provider';
import { LocaleProvider } from '@/i18n/provider';
import { defaultLocale, localeStorageKey } from '@/i18n/config';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const vazirmatn = Vazirmatn({
  variable: '--font-vazirmatn',
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'RateGuard Lite',
  description: 'API key management and rate limiting',
};

const localeBootScript = `(function(){try{var k=${JSON.stringify(localeStorageKey)};var d=${JSON.stringify(defaultLocale)};var l=localStorage.getItem(k)||d;if(l!=='en'&&l!=='fa')l=d;var r=document.documentElement;r.lang=l;r.dir=l==='fa'?'rtl':'ltr';r.dataset.locale=l;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={defaultLocale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: localeBootScript }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${vazirmatn.variable} antialiased`}
      >
        <LocaleProvider>
          <QueryProvider>{children}</QueryProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
