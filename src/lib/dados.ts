// Consultas ao banco usadas pelas páginas (somente servidor).
import { db } from './db';
import type { Evento } from './config';
import type { DadosEnvio, Envio, HorarioPublico, Local, LocalEnvio, Missa } from './tipos';

const CAMPOS_LOCAL = 'id,tipo,nome,cidade,forania,endereco,telefone,paroquia_id,lat,lng,geo_aprox';

export type ParoquiaComCapelas = Local & { capelas: Local[] };

export async function listarLocais(): Promise<Local[]> {
  const { data, error } = await db().from('locais').select(CAMPOS_LOCAL).order('nome').limit(5000);
  if (error) throw error;
  return data as Local[];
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
    .select('local_id,evento,dia,hora,transmitida,link_transmissao,observacao,locais!horarios_local_id_fkey(nome,endereco)')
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
): Promise<{ origem: 'pendente' | 'publicado' | 'vazio'; dados: DadosEnvio; observacao_geral: string; enviado_em: string | null }> {
  const { data: pend } = await db()
    .from('envios')
    .select('dados,observacao_geral,criado_em')
    .eq('paroquia_id', paroquiaId)
    .eq('status', 'pendente')
    .order('criado_em', { ascending: false })
    .limit(1);
  if (pend && pend[0]) {
    return { origem: 'pendente', dados: pend[0].dados, observacao_geral: pend[0].observacao_geral, enviado_em: pend[0].criado_em };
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
    return { origem: 'publicado', dados: pub, observacao_geral: ap?.[0]?.observacao_geral ?? '', enviado_em: ap?.[0]?.criado_em ?? null };
  }
  return { origem: 'vazio', dados: { locais: [] }, observacao_geral: '', enviado_em: null };
}

export async function horariosPublicos(evento: Evento): Promise<HorarioPublico[]> {
  const { data, error } = await db()
    .from('horarios')
    .select(
      `id,evento,dia,hora,transmitida,link_transmissao,observacao,
       local:locais!horarios_local_id_fkey(${CAMPOS_LOCAL}),
       paroquia:locais!horarios_paroquia_id_fkey(id,nome)`,
    )
    .eq('evento', evento)
    .order('hora')
    .limit(5000);
  if (error) throw error;
  return (data as any[]).map((h) => ({ ...h, hora: hhmm(h.hora) }));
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

// ---------- Comparação entre versões (para o administrador ver o que mudou) ----------

export type Mudanca =
  | { tipo: 'adicionada'; local: string; missa: Missa }
  | { tipo: 'removida'; local: string; missa: Missa }
  | { tipo: 'alterada'; local: string; antes: Missa; depois: Missa }
  | { tipo: 'endereco'; local: string; antes: string; depois: string };

const chaveLocal = (l: LocalEnvio) => (l.local_id ? `id:${l.local_id}` : `novo:${l.nome.trim().toLowerCase()}`);
const chaveMissa = (m: Missa) => `${m.evento}|${m.dia}|${m.hora}`;
const mesmaMissa = (a: Missa, b: Missa) =>
  a.transmitida === b.transmitida && a.link_transmissao === b.link_transmissao && a.observacao === b.observacao;

export function compararVersoes(antes: DadosEnvio, depois: DadosEnvio): Mudanca[] {
  const out: Mudanca[] = [];
  const mapaAntes = new Map(antes.locais.map((l) => [chaveLocal(l), l]));
  const vistos = new Set<string>();
  for (const ld of depois.locais) {
    const k = chaveLocal(ld);
    vistos.add(k);
    const la = mapaAntes.get(k);
    const missasAntes = new Map((la?.missas ?? []).map((m) => [chaveMissa(m), m]));
    if (la && ld.endereco && la.endereco !== ld.endereco) {
      out.push({ tipo: 'endereco', local: ld.nome, antes: la.endereco, depois: ld.endereco });
    }
    const usados = new Set<string>();
    for (const m of ld.missas) {
      const ma = missasAntes.get(chaveMissa(m));
      usados.add(chaveMissa(m));
      if (!ma) out.push({ tipo: 'adicionada', local: ld.nome, missa: m });
      else if (!mesmaMissa(ma, m)) out.push({ tipo: 'alterada', local: ld.nome, antes: ma, depois: m });
    }
    for (const [k2, ma] of missasAntes) if (!usados.has(k2)) out.push({ tipo: 'removida', local: ld.nome, missa: ma });
  }
  for (const [k, la] of mapaAntes) {
    if (vistos.has(k)) continue;
    for (const m of la.missas) out.push({ tipo: 'removida', local: la.nome, missa: m });
  }
  return out;
}
