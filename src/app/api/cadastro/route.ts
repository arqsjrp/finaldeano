import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { envioSchema } from '@/lib/validacao';

export async function POST(req: Request) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Dados inválidos' }, { status: 400 });
  }
  const r = envioSchema.safeParse(corpo);
  if (!r.success) {
    const msg = r.error.issues[0]?.message ?? 'Dados inválidos';
    return NextResponse.json({ erro: msg }, { status: 400 });
  }
  const e = r.data;
  if (e.site) return NextResponse.json({ ok: true }); // robô: finge sucesso

  const totalMissas = e.dados.locais.reduce((n, l) => n + l.missas.length, 0);
  if (totalMissas === 0) return NextResponse.json({ erro: 'Informe pelo menos um horário de missa' }, { status: 400 });
  if (totalMissas > 300) return NextResponse.json({ erro: 'Horários demais' }, { status: 400 });

  // a paróquia existe?
  const { data: par } = await db().from('locais').select('id,tipo').eq('id', e.paroquia_id).single();
  if (!par || par.tipo !== 'paroquia') return NextResponse.json({ erro: 'Paróquia não encontrada' }, { status: 400 });

  // cada local informado precisa ser a própria paróquia, uma capela dela ou uma capela sem paróquia
  const ids = [...new Set(e.dados.locais.map((l) => l.local_id).filter((x): x is number => x !== null))];
  if (ids.length) {
    const { data: locais } = await db().from('locais').select('id,tipo,paroquia_id').in('id', ids);
    const validos = new Set(
      (locais ?? [])
        .filter((l) => l.id === e.paroquia_id || (l.tipo === 'capela' && (l.paroquia_id === e.paroquia_id || l.paroquia_id === null)))
        .map((l) => l.id),
    );
    if (ids.some((id) => !validos.has(id))) {
      return NextResponse.json({ erro: 'Um dos locais não pertence a esta paróquia' }, { status: 400 });
    }
  }

  // locais sem nenhuma missa não entram no envio
  const dados = { locais: e.dados.locais.filter((l) => l.missas.length > 0) };

  const { error } = await db().from('envios').insert({
    paroquia_id: e.paroquia_id,
    responsavel: e.responsavel,
    contato: e.contato,
    observacao_geral: e.observacao_geral,
    dados,
  });
  if (error) {
    console.error(error);
    return NextResponse.json({ erro: 'Não foi possível salvar. Tente novamente.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
