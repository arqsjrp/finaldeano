import type { Metadata, Viewport } from 'next';
import { Cinzel, Roboto } from 'next/font/google';
import './globals.css';
import { NOME_ARQUIDIOCESE, TITULO_SITE } from '@/lib/config';

// Roboto é a fonte do site da Arquidiocese; Cinzel lembra as letras romanas do banner oficial.
const roboto = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-roboto' });
const cinzel = Cinzel({ subsets: ['latin'], variable: '--font-cinzel' });

export const metadata: Metadata = {
  title: `${TITULO_SITE} – ${NOME_ARQUIDIOCESE}`,
  description: 'Encontre os horários das missas de Natal e Ano Novo nas paróquias e capelas da Arquidiocese.',
};

export const viewport: Viewport = { themeColor: '#1151d3', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${roboto.variable} ${cinzel.variable}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
