import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { ANO_NATAL } from '@/lib/config';

// Imagem que aparece ao compartilhar o link (WhatsApp, Facebook, Instagram…).
export const alt = 'Missas de Natal e Ano Novo – Arquidiocese de São José do Rio Preto';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Imagem() {
  const brasao = await readFile(join(process.cwd(), 'public/img/brasao-arquidiocese.png'));
  const src = `data:image/png;base64,${brasao.toString('base64')}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          padding: '0 70px',
          gap: 56,
          color: 'white',
          background: 'linear-gradient(100deg, #142f6e 0%, #1b3f9a 45%, #4a2a66 75%, #8e1b1f 100%)',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={326} height={450} alt="" />
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ fontSize: 26, letterSpacing: 6, color: '#f3d77a', textTransform: 'uppercase' }}>Arquidiocese de São José do Rio Preto</div>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05, marginTop: 18 }}>Missas de Natal</div>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05 }}>e Ano Novo</div>
          <div style={{ fontSize: 32, marginTop: 26, color: 'rgba(255,255,255,0.88)' }}>
            {`Horários das paróquias e capelas · ${ANO_NATAL}/${ANO_NATAL + 1}`}
          </div>
          <div
            style={{
              display: 'flex',
              marginTop: 34,
              padding: '12px 26px',
              borderRadius: 999,
              background: '#f3d77a',
              color: '#202f5b',
              fontSize: 28,
              fontWeight: 700,
              alignSelf: 'flex-start',
            }}
          >
            Encontre a missa mais perto de você
          </div>
        </div>
      </div>
    ),
    size,
  );
}
