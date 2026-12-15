// Registro de atividades (log). Somente servidor.
import { db } from './db';

export type Categoria = 'envio' | 'horarios' | 'paroquia' | 'capela' | 'forania';

export type Atividade = {
  id: number;
  criado_em: string;
  categoria: Categoria;
  acao: string;
  descricao: string;
  autor: string;
  detalhes: Record<string, unknown>;
};

/** Grava uma atividade. Nunca derruba a ação principal se o registro falhar. */
export async function registrar(
  categoria: Categoria,
  acao: string,
  descricao: string,
  detalhes: Record<string, unknown> = {},
  autor = 'Administração',
): Promise<void> {
  try {
    const { error } = await db().from('atividades').insert({ categoria, acao, descricao, autor, detalhes });
    if (error) console.error('registrar atividade:', error.message);
  } catch (e) {
    console.error('registrar atividade:', e);
  }
}

export async function listarAtividades(filtro: { categoria?: string; q?: string; limite?: number }): Promise<Atividade[]> {
  let consulta = db()
    .from('atividades')
    .select('id,criado_em,categoria,acao,descricao,autor,detalhes')
    .order('criado_em', { ascending: false })
    .limit(filtro.limite ?? 300);
  if (filtro.categoria) consulta = consulta.eq('categoria', filtro.categoria);
  if (filtro.q) consulta = consulta.ilike('descricao', `%${filtro.q.replace(/[%_,()]/g, ' ').trim()}%`);
  const { data, error } = await consulta;
  if (error) throw error;
  return (data ?? []) as Atividade[];
}

export async function nomeParoquia(id: number): Promise<string> {
  const { data } = await db().from('locais').select('nome,cidade').eq('id', id).maybeSingle();
  return data ? `${data.nome} (${data.cidade})` : `#${id}`;
}

/** Resumo legível das alterações de um envio, ex.: "+19h Véspera de Natal (Matriz); −8h Dia de Natal (Capela X)" */
export function resumoAlteracoes(alts: { tipo: string; local: string; missa?: { evento: string; dia: string; hora: string }; depois?: unknown }[]) {
  const nomeDia: Record<string, string> = {
    'natal|vespera': 'Véspera de Natal',
    'natal|dia': 'Dia de Natal',
    'ano_novo|vespera': 'Véspera de Ano Novo',
    'ano_novo|dia': 'Dia 1º',
  };
  const sinal: Record<string, string> = { adicionada: '+', removida: '−', alterada: '~', endereco: 'endereço' };
  return alts
    .slice(0, 12)
    .map((a) => {
      const m = a.missa ?? (a.depois as { evento: string; dia: string; hora: string } | undefined);
      if (a.tipo === 'endereco' || !m) return `${sinal[a.tipo] ?? a.tipo} (${a.local})`;
      return `${sinal[a.tipo] ?? a.tipo}${m.hora} ${nomeDia[`${m.evento}|${m.dia}`] ?? ''} (${a.local})`;
    })
    .join('; ')
    .concat(alts.length > 12 ? `; e mais ${alts.length - 12}` : '');
}

/** "campo: antes → depois" só dos campos que mudaram */
export function diferencas(antes: Record<string, unknown>, depois: Record<string, unknown>, rotulos: Record<string, string>) {
  const out: string[] = [];
  const mudou: Record<string, { antes: unknown; depois: unknown }> = {};
  for (const [k, rotulo] of Object.entries(rotulos)) {
    const a = (antes[k] ?? '') as string;
    const d = (depois[k] ?? '') as string;
    if (String(a) !== String(d)) {
      out.push(`${rotulo}: "${a || '—'}" → "${d || '—'}"`);
      mudou[k] = { antes: a, depois: d };
    }
  }
  return { texto: out.join('; '), mudou };
}
