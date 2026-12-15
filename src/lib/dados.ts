// Consultas ao banco usadas pelas páginas (somente servidor).
import { db } from './db';
import type { Evento } from './config';
import type { DadosEnvio, Envio, HorarioPublico, Local, LocalEnvio, Missa } from './tipos';

const CAMPOS_LOCAL = 'id,tipo,nome,cidade,forania,endereco,telefone,paroquia_id,lat,lng,geo_aprox';

export type ParoquiaComCapelas = Local & { capelas: Local[] };

/** Paróquias e capelas ativas (as "excluídas" pelo admin ficam de fora). */
export async function listarLocais(): Promise<Local[]> {
  const { data, error } = await db().from('locais').select(CAMPOS_LOCAL).eq('ativo', true).order('nome').limit(5000);
  if (error) throw error;
  return data as Local[];
}

/** Paróquias e capelas "excluídas" (ocultas), para poder restaurar. */
export async function listarExcluidos(): Promise<Local[]> {
  const { data, error } = await db().from('locais').select(CAMPOS_LOCAL).eq('ativo', false).order('nome').limit(5000);
  if (error) throw error;
  return data as Local[];
}

export type Forania = { id: number; nome: string; ativo: boolean };

/** Todas as foranias cadastradas (ativas e "excluídas"). */
export async function listarTodasForanias(): Promise<Forania[]> {
  const { data, error } = await db().from('foranias').select('id,nome,ativo').order('nome').limit(500);
  if (error) throw error;
  return (data ?? []) as Forania[];
}

/** Nomes das foranias ativas, para os campos de escolha. */
export async function listarForanias(): Promise<string[]> {
  return (await listarTodasForanias()).filter((f) => f.ativo).map((f) => f.nome).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export async function listarParoquias(): Promise<{ paroquias: ParoquiaComCapelas[]; capelasSemVinculo: Local[] }> {
  const locais = await listarLocais();
  const paroquias = locais
    .filter((l) => l.tipo === 'paroquia')
    .map((p) => ({ ...p, capelas: locais.filter((c) => c.paroquia_id === p.id) }))
    .sort((a, b) => a.cidade.localeCompare(b.cidade, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
  const capelasSemVinculo = locais.filter((l) => l.tipo === 'capela' && l.paroquia_id === null);
  return { paroquias, capelasSemVinculo };
}

const hhmm = (t: string) => t.slice(0, 5);

/** Monta a versão publicada da paróquia no mesmo formato de um envio. */
export async function versaoPublicada(paroquiaId: number): Promise<DadosEnvio> {
  const { data, error } = await db()
    .from('horarios')
    .select('local_id,evento,dia,hora,transmitida,link_transmissao,observacao,marcadores,locais!horarios_local_id_fkey(nome,endereco)')
    .eq('paroquia_id', paroquiaId)
    .order('hora');
  if (error) throw error;
  const porLocal = new Map<number, LocalEnvio>();
  for (const h of data as any[]) {
    let l = porLocal.get(h.local_id);
    if (!l) {
      l = { local_id: h.local_id, nome: h.locais?.nome ?? '', endereco: h.locais?.endereco ?? '', missas: [] };
      porLocal.set(h.local_id, l);
    }
    l.missas.push({
      evento: h.evento,
      dia: h.dia,
      hora: hhmm(h.hora),
      transmitida: h.transmitida,
      link_transmissao: h.link_transmissao,
      observacao: h.observacao,
      marcadores: h.marcadores ?? [],
    });
  }
  return { locais: [...porLocal.values()] };
}

/**
 * Versão que o formulário deve carregar ao reenviar: o envio pendente mais recente
 * (se houver) ou o que está publicado. Assim o reenvio parte do que já foi informado.
 */
export async function versaoParaEdicao(
  paroquiaId: number,
): Promise<{
  origem: 'pendente' | 'publicado' | 'vazio';
  envio_id: string | null;
  dados: DadosEnvio;
  observacao_geral: string;
  enviado_em: string | null;
}> {
  const { data: pend } = await db()
    .from('envios')
    .select('id,dados,observacao_geral,criado_em')
    .eq('paroquia_id', paroquiaId)
    .eq('status', 'pendente')
    .order('criado_em', { ascending: false })
    .limit(1);
  if (pend && pend[0]) {
    return {
      origem: 'pendente',
      envio_id: pend[0].id,
      dados: pend[0].dados,
      observacao_geral: pend[0].observacao_geral,
      enviado_em: pend[0].criado_em,
    };
  }
  const pub = await versaoPublicada(paroquiaId);
  if (pub.locais.length) {
    const { data: ap } = await db()
      .from('envios')
      .select('observacao_geral,criado_em')
      .eq('paroquia_id', paroquiaId)
      .eq('status', 'aprovado')
      .order('criado_em', { ascending: false })
      .limit(1);
    return {
      origem: 'publicado',
      envio_id: null,
      dados: pub,
      observacao_geral: ap?.[0]?.observacao_geral ?? '',
      enviado_em: ap?.[0]?.criado_em ?? null,
    };
  }
  return { origem: 'vazio', envio_id: null, dados: { locais: [] }, observacao_geral: '', enviado_em: null };
}

/** id do local -> endereço cadastrado */
export async function enderecosDe(ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await db().from('locais').select('id,endereco').in('id', ids);
  if (error) throw error;
  return new Map((data ?? []).map((l) => [l.id as number, (l.endereco as string) ?? '']));
}

export async function horariosPublicos(evento: Evento): Promise<HorarioPublico[]> {
  const { data, error } = await db()
    .from('horarios')
    .select(
      `id,evento,dia,hora,transmitida,link_transmissao,observacao,marcadores,
       local:locais!horarios_local_id_fkey!inner(${CAMPOS_LOCAL}),
       paroquia:locais!horarios_paroquia_id_fkey!inner(id,nome)`,
    )
    .eq('evento', evento)
    // capelas e paróquias "excluídas" não aparecem no site
    .eq('local.ativo', true)
    .eq('paroquia.ativo', true)
    .order('hora')
    .limit(5000);
  if (error) throw error;
  return (data as any[]).map((h) => ({ ...h, hora: hhmm(h.hora), marcadores: h.marcadores ?? [] }));
}

export async function listarEnvios(status: Envio['status'][]): Promise<(Envio & { paroquia: Local })[]> {
  const { data, error } = await db()
    .from('envios')
    .select(`*, paroquia:locais!envios_paroquia_id_fkey(${CAMPOS_LOCAL})`)
    .in('status', status)
    .order('criado_em', { ascending: false })
    .limit(500);
  if (error) throw error;
  return data as any;
}

export async function paroquiasQueEnviaram(): Promise<Set<number>> {
  const { data, error } = await db().from('envios').select('paroquia_id').in('status', ['pendente', 'aprovado']).limit(5000);
  if (error) throw error;
  return new Set((data ?? []).map((d) => d.paroquia_id));
}

