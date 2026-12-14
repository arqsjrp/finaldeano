import { NextResponse } from 'next/server';
import { calcularAlteracoes } from '@/lib/alteracoes';
import { enderecosDe, versaoPublicada } from '@/lib/dados';
import { db } from '@/lib/db';
import { envioSchema } from '@/lib/validacao';

const erro = (msg: string, status = 400) => NextResponse.json({ erro: msg }, { status });

export async function POST(req: Request) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return erro('Dados inválidos');
  }
  const r = envioSchema.safeParse(corpo);
  if (!r.success) return erro(r.error.issues[0]?.message ?? 'Dados inválidos');
  const e = r.data;
  if (e.site) return NextResponse.json({ ok: true }); // robô: finge sucesso

  const totalMissas = e.dados.locais.reduce((n, l) => n + l.missas.length, 0);
  if (totalMissas > 300) return erro('Horários demais');

  // a paróquia existe?
  const { data: par } = await db().from('locais').select('id,tipo').eq('id', e.paroquia_id).single();
  if (!par || par.tipo !== 'paroquia') return erro('Paróquia não encontrada');

  // cada local informado precisa ser a própria paróquia, uma capela dela ou uma capela sem paróquia
  const ids = [...new Set(e.dados.locais.map((l) => l.local_id).filter((x): x is number => x !== null))];
  if (ids.length) {
    const { data: locais } = await db().from('locais').select('id,tipo,paroquia_id').in('id', ids);
    const validos = new Set(
      (locais ?? [])
        .filter((l) => l.id === e.paroquia_id || (l.tipo === 'capela' && (l.paroquia_id === e.paroquia_id || l.paroquia_id === null)))
        .map((l) => l.id),
    );
    if (ids.some((id) => !validos.has(id))) return erro('Um dos locais não pertence a esta paróquia');
  }

  // envio pendente que foi corrigido por este
  let origem: { id: string; dados: typeof e.dados } | null = null;
  if (e.origem_envio_id) {
    const { data } = await db()
      .from('envios')
      .select('id,dados')
      .eq('id', e.origem_envio_id)
      .eq('paroquia_id', e.paroquia_id)
      .eq('status', 'pendente')
      .maybeSingle();
    origem = data;
  }

  // alterações em relação ao que está publicado
  const publicado = await versaoPublicada(e.paroquia_id);
  const alteracoes = calcularAlteracoes(publicado, e.dados, await enderecosDe(ids));
  if (!alteracoes.length) return erro('Nenhuma alteração em relação aos horários já publicados.');
  if (origem && !calcularAlteracoes(origem.dados, e.dados, new Map()).length && sameEnderecos(origem.dados, e.dados)) {
    return erro('Nada mudou desde o último envio, que já está aguardando aprovação.');
  }

  const { error } = await db().from('envios').insert({
    paroquia_id: e.paroquia_id,
    responsavel: e.responsavel,
    contato: e.contato,
    observacao_geral: e.observacao_geral,
    dados: { locais: e.dados.locais.filter((l) => l.missas.length > 0) }, // versão completa, para consulta
    alteracoes,
    origem_envio_id: origem?.id ?? null,
  });
  if (error) {
    console.error(error);
    return erro('Não foi possível salvar. Tente novamente.', 500);
  }
  return NextResponse.json({ ok: true, alteracoes: alteracoes.length });
}

function sameEnderecos(a: { locais: { local_id: number | null; nome: string; endereco: string }[] }, b: typeof a) {
  const k = (x: typeof a) =>
    x.locais
      .filter((l) => l.endereco.trim())
      .map((l) => `${l.local_id ?? l.nome}=${l.endereco.trim()}`)
      .sort()
      .join('|');
  return k(a) === k(b);
}
