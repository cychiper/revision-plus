import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  title: 'Revision+',
  description:
    'HK primary school exam revision — AI-generated practice from your worksheets.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // suppressHydrationWarning on <html>: browser extensions (e.g. Google
  // Chat) inject attributes like __gcrremoteframetoken into <html> before
  // React hydrates, causing a harmless hydration mismatch. This prop tells
  // React to skip diffing <html>'s attributes. Safe — we don't depend on
  // <html> attributes in render output (useHtmlLang sets lang in an effect).
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.className} bg-background text-foreground min-h-dvh antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
