import type { Metadata, Viewport } from 'next';
import { Cinzel, Roboto } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';
import { NOME_ARQUIDIOCESE, TITULO_SITE } from '@/lib/config';

// Roboto é a fonte do site da Arquidiocese; Cinzel lembra as letras romanas do banner oficial.
const roboto = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-roboto' });
const cinzel = Cinzel({ subsets: ['latin'], variable: '--font-cinzel' });

const URL_SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'http://localhost:3000';
const DESCRICAO = 'Encontre os horários das missas de Natal e Ano Novo nas paróquias e capelas da Arquidiocese, com mapa e busca.';

export const metadata: Metadata = {
  metadataBase: new URL(URL_SITE),
  title: `${TITULO_SITE} – ${NOME_ARQUIDIOCESE}`,
  description: DESCRICAO,
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: NOME_ARQUIDIOCESE,
    title: TITULO_SITE,
    description: DESCRICAO,
  },
  twitter: { card: 'summary_large_image', title: TITULO_SITE, description: DESCRICAO },
};

export const viewport: Viewport = { themeColor: '#1151d3', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${roboto.variable} ${cinzel.variable}`}>
      <body className="min-h-dvh">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
