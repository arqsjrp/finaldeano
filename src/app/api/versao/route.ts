import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { eventoAtual } from '@/lib/config';
import { horariosPublicos } from '@/lib/dados';

// "Impressão digital" dos horários publicados. A página pública consulta a cada minuto e só recarrega se mudar.
// Fica em cache na Vercel por 60 s: o banco é consultado no máximo 1 vez por minuto, não importa quantos visitantes.
export const dynamic = 'force-dynamic';

export async function GET() {
  const evento = eventoAtual();
  const horarios = await horariosPublicos(evento);
  const versao = createHash('sha1').update(evento).update(JSON.stringify(horarios)).digest('hex').slice(0, 16);
  return NextResponse.json(
    { versao },
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=30' } },
  );
}
