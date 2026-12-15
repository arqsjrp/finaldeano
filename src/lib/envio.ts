// Validação e gravação de um envio (usado pelo formulário das paróquias e pela edição do administrador). Somente servidor.
import { calcularAlteracoes } from './alteracoes';
import { enderecosDe, versaoPublicada } from './dados';
import { db } from './db';
import type { EnvioEntrada } from './validacao';

type Resultado =
  | { ok: true; id: string; alteracoes: number; lista: ReturnType<typeof calcularAlteracoes> }
  | { ok: false; erro: string; status: number };

const falha = (erro: string, status = 400): Resultado => ({ ok: false, erro, status });

export async function gravarEnvio(e: EnvioEntrada): Promise<Resultado> {
  const totalMissas = e.dados.locais.reduce((n, l) => n + l.missas.length, 0);
  if (totalMissas > 300) return falha('Horários demais');

  // a paróquia existe?
  const { data: par } = await db().from('locais').select('id,tipo,ativo').eq('id', e.paroquia_id).single();
  if (!par || par.tipo !== 'paroquia' || !par.ativo) return falha('Paróquia não encontrada');

  // cada local informado precisa ser a própria paróquia, uma capela dela ou uma capela sem paróquia
  const ids = [...new Set(e.dados.locais.map((l) => l.local_id).filter((x): x is number => x !== null))];
  if (ids.length) {
    const { data: locais } = await db().from('locais').select('id,tipo,paroquia_id,ativo').in('id', ids);
    const validos = new Set(
      (locais ?? [])
        .filter((l) => l.ativo)
        .filter((l) => l.id === e.paroquia_id || (l.tipo === 'capela' && (l.paroquia_id === e.paroquia_id || l.paroquia_id === null)))
        .map((l) => l.id),
    );
    if (ids.some((id) => !validos.has(id))) return falha('Um dos locais não pertence a esta paróquia');
  }

  // envio pendente que foi corrigido por este
  let origem: { id: string; dados: EnvioEntrada['dados'] } | null = null;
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
  if (!alteracoes.length) return falha('Nenhuma alteração em relação aos horários já publicados.');
  if (origem && !calcularAlteracoes(origem.dados, e.dados, new Map()).length && mesmosEnderecos(origem.dados, e.dados)) {
    return falha('Nada mudou desde o último envio, que já está aguardando aprovação.');
  }

  const { data, error } = await db()
    .from('envios')
    .insert({
      paroquia_id: e.paroquia_id,
      responsavel: e.responsavel,
      contato: e.contato,
      observacao_geral: e.observacao_geral,
      dados: { locais: e.dados.locais.filter((l) => l.missas.length > 0) }, // versão completa, para consulta
      alteracoes,
      origem_envio_id: origem?.id ?? null,
    })
    .select('id')
    .single();
  if (error || !data) {
    console.error(error);
    return falha('Não foi possível salvar. Tente novamente.', 500);
  }
  return { ok: true, id: data.id, alteracoes: alteracoes.length, lista: alteracoes };
}

function mesmosEnderecos(a: { locais: { local_id: number | null; nome: string; endereco: string }[] }, b: typeof a) {
  const k = (x: typeof a) =>
    x.locais
      .filter((l) => l.endereco.trim())
      .map((l) => `${l.local_id ?? l.nome}=${l.endereco.trim()}`)
      .sort()
      .join('|');
  return k(a) === k(b);
}
