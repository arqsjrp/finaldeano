// Cálculo das alterações de um envio. Um envio NÃO substitui o que está publicado:
// guardamos só o que a paróquia mudou, e a aprovação aplica essas mudanças por cima do publicado.
import type { DadosEnvio, LocalEnvio, Missa } from './tipos';

export type Alteracao =
  | { tipo: 'adicionada'; local_id: number | null; local: string; missa: Missa }
  | { tipo: 'removida'; local_id: number | null; local: string; missa: Missa }
  | { tipo: 'alterada'; local_id: number | null; local: string; antes: Missa; depois: Missa }
  | { tipo: 'endereco'; local_id: number | null; local: string; antes: string; depois: string };

const chaveLocal = (l: Pick<LocalEnvio, 'local_id' | 'nome'>) =>
  l.local_id ? `id:${l.local_id}` : `novo:${l.nome.trim().toLowerCase()}`;
export const chaveMissa = (m: Missa) => `${m.evento}|${m.dia}|${m.hora}`;
const chaveMarc = (m: Missa) => [...(m.marcadores ?? [])].sort().join(',');
const mesmosDetalhes = (a: Missa, b: Missa) =>
  a.transmitida === b.transmitida &&
  a.link_transmissao === b.link_transmissao &&
  a.observacao === b.observacao &&
  chaveMarc(a) === chaveMarc(b);

/**
 * Compara a versão de partida (`antes`) com a versão enviada (`depois`).
 * Locais que não vieram no envio não sofrem alteração.
 * `enderecosAtuais` (id do local -> endereço cadastrado) gera as alterações de endereço.
 */
export function calcularAlteracoes(antes: DadosEnvio, depois: DadosEnvio, enderecosAtuais: Map<number, string> = new Map()): Alteracao[] {
  const out: Alteracao[] = [];
  const mapaAntes = new Map(antes.locais.map((l) => [chaveLocal(l), l]));
  for (const ld of depois.locais) {
    const la = mapaAntes.get(chaveLocal(ld));
    const base = { local_id: ld.local_id, local: ld.nome };

    if (ld.local_id && ld.endereco.trim()) {
      const atual = enderecosAtuais.get(ld.local_id) ?? la?.endereco ?? '';
      if (atual.trim() !== ld.endereco.trim()) out.push({ ...base, tipo: 'endereco', antes: atual, depois: ld.endereco.trim() });
    }

    const missasAntes = new Map((la?.missas ?? []).map((m) => [chaveMissa(m), m]));
    const vistas = new Set<string>();
    for (const m of ld.missas) {
      const k = chaveMissa(m);
      if (vistas.has(k)) continue; // horário repetido no mesmo dia
      vistas.add(k);
      const ma = missasAntes.get(k);
      if (!ma) out.push({ ...base, tipo: 'adicionada', missa: m });
      else if (!mesmosDetalhes(ma, m)) out.push({ ...base, tipo: 'alterada', antes: ma, depois: m });
    }
    for (const [k, ma] of missasAntes) if (!vistas.has(k)) out.push({ ...base, tipo: 'removida', missa: ma });
  }
  return out;
}

/** Aplica alterações sobre uma versão (usado para mostrar "como vai ficar"). */
export function aplicarAlteracoes(base: DadosEnvio, alts: Alteracao[]): DadosEnvio {
  const locais = new Map(base.locais.map((l) => [chaveLocal(l), { ...l, missas: [...l.missas] }]));
  for (const a of alts) {
    const k = chaveLocal({ local_id: a.local_id, nome: a.local });
    let l = locais.get(k);
    if (!l) {
      l = { local_id: a.local_id, nome: a.local, endereco: '', missas: [] };
      locais.set(k, l);
    }
    if (a.tipo === 'endereco') l.endereco = a.depois;
    else {
      const m = a.tipo === 'alterada' ? a.depois : a.missa;
      l.missas = l.missas.filter((x) => chaveMissa(x) !== chaveMissa(m));
      if (a.tipo !== 'removida') l.missas.push(m);
    }
  }
  const lista = [...locais.values()].filter((l) => l.missas.length);
  for (const l of lista) l.missas.sort((a, b) => chaveMissa(a).localeCompare(chaveMissa(b)));
  return { locais: lista };
}
