import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { QueryProvider } from '@/components/providers/query-provider';
import { ToastProvider } from '@/components/ui/toast';
import { ThemeProvider } from '@/theme/provider';
import { LocaleProvider } from '@/i18n/provider';
import { defaultLocale, localeStorageKey } from '@/i18n/config';
import { defaultTheme, themeStorageKey } from '@/theme/config';
import './globals.css';

const geistSans = localFont({
  src: [
    {
      path: '../fonts/geist-sans-latin-ext.woff2',
      weight: '100 900',
      style: 'normal',
    },
    {
      path: '../fonts/geist-sans-latin.woff2',
      weight: '100 900',
      style: 'normal',
    },
  ],
  variable: '--font-geist-sans',
  display: 'swap',
});

const geistMono = localFont({
  src: [
    {
      path: '../fonts/geist-mono-latin-ext.woff2',
      weight: '100 900',
      style: 'normal',
    },
    {
      path: '../fonts/geist-mono-latin.woff2',
      weight: '100 900',
      style: 'normal',
    },
  ],
  variable: '--font-geist-mono',
  display: 'swap',
});

const vazirmatn = localFont({
  src: [
    {
      path: '../fonts/vazirmatn-arabic.woff2',
      weight: '400 700',
      style: 'normal',
    },
    {
      path: '../fonts/vazirmatn-latin-ext.woff2',
      weight: '400 700',
      style: 'normal',
    },
    {
      path: '../fonts/vazirmatn-latin.woff2',
      weight: '400 700',
      style: 'normal',
    },
  ],
  variable: '--font-vazirmatn',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'RateGuard Lite',
  description: 'API key management and rate limiting',
};

const bootScript = `(function(){try{var lk=${JSON.stringify(localeStorageKey)};var ld=${JSON.stringify(defaultLocale)};var l=localStorage.getItem(lk)||ld;if(l!=='en'&&l!=='fa')l=ld;var r=document.documentElement;r.lang=l;r.dir=l==='fa'?'rtl':'ltr';r.dataset.locale=l;var tk=${JSON.stringify(themeStorageKey)};var td=${JSON.stringify(defaultTheme)};var t=localStorage.getItem(tk)||td;if(t!=='light'&&t!=='dark'&&t!=='system')t=td;var dark=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);r.classList.toggle('dark',dark);r.dataset.theme=t;r.style.colorScheme=dark?'dark':'light';}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={defaultLocale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${vazirmatn.variable} antialiased`}
      >
        <ThemeProvider>
          <LocaleProvider>
            <QueryProvider>
              <ToastProvider>{children}</ToastProvider>
            </QueryProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
