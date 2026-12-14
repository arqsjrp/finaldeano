import type { Metadata, Viewport } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import './globals.css';
import { NOME_ARQUIDIOCESE, TITULO_SITE } from '@/lib/config';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces' });

export const metadata: Metadata = {
  title: `${TITULO_SITE} – ${NOME_ARQUIDIOCESE}`,
  description: 'Encontre os horários das missas de Natal e Ano Novo nas paróquias e capelas da Arquidiocese.',
};

export const viewport: Viewport = { themeColor: '#0b1630', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${fraunces.variable}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
