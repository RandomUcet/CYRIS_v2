import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/contexts/AuthContext';
import { ReadinessProvider } from '@/contexts/ReadinessContext';
import { EventProvider } from '@/contexts/EventContext';
import { PreferencesProvider } from '@/contexts/PreferencesContext';

const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

const fontStackStyle = {
  '--font-sans': "var(--font-inter), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  '--font-mono': "var(--font-jetbrains-mono), 'SFMono-Regular', Menlo, Consolas, monospace",
} as CSSProperties;

export const metadata: Metadata = {
  title: 'CYRIS — Cybertron Registry & Intelligence System',
  description: 'Cybertron Registry & Intelligence System',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} style={fontStackStyle}>
      <body>
        <AuthProvider>
          <PreferencesProvider>
            <EventProvider>
              <ReadinessProvider>{children}</ReadinessProvider>
            </EventProvider>
          </PreferencesProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
