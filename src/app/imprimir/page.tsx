import type { Metadata } from 'next';
import { ANO_NATAL, NOME_DIA, dataCurta, eventoAtual, type Evento } from '@/lib/config';
import { horariosPublicos, listarForanias } from '@/lib/dados';
import { MARCADORES, type HorarioPublico } from '@/lib/tipos';
import { formatarHora } from '@/lib/util';
import Brasao from '@/components/Brasao';
import BotaoImprimir from './BotaoImprimir';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Lista para impressão – Missas de Natal e Ano Novo', robots: { index: false } };

type Busca = { evento?: string; forania?: string; cidade?: string; agrupar?: string };

export default async function Imprimir({ searchParams }: { searchParams: Promise<Busca> }) {
  const p = await searchParams;
  const evento: Evento = p.evento === 'natal' || p.evento === 'ano_novo' ? p.evento : eventoAtual();
  const agrupar = p.agrupar === 'cidade' ? 'cidade' : 'forania';
  const [todos, foranias] = await Promise.all([horariosPublicos(evento), listarForanias()]);
  const cidades = [...new Set(todos.map((h) => h.local.cidade))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const horarios = todos.filter((h) => (!p.forania || h.local.forania === p.forania) && (!p.cidade || h.local.cidade === p.cidade));

  // seção (forania ou cidade) -> local -> horários
  const secoes = new Map<string, Map<number, HorarioPublico[]>>();
  for (const h of horarios) {
    const s = agrupar === 'cidade' ? h.local.cidade : h.local.forania ? `Forania ${h.local.forania}` : 'Outras';
    if (!secoes.has(s)) secoes.set(s, new Map());
    const m = secoes.get(s)!;
    m.set(h.local.id, [...(m.get(h.local.id) ?? []), h]);
  }
  const ordenadas = [...secoes.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  const titulo = evento === 'natal' ? `Missas de Natal ${ANO_NATAL}` : `Missas de Ano Novo ${ANO_NATAL + 1}`;

  return (
    <main className="mx-auto max-w-4xl bg-white px-6 py-8 text-slate-900 print:max-w-none print:px-0 print:py-0">
      {/* opções (não saem na impressão) */}
      <form className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 print:hidden" action="/imprimir">
        <Campo rotulo="Celebração">
          <select name="evento" className="campo" defaultValue={evento}>
            <option value="natal">Natal</option>
            <option value="ano_novo">Ano Novo</option>
          </select>
        </Campo>
        <Campo rotulo="Forania">
          <select name="forania" className="campo" defaultValue={p.forania ?? ''}>
            <option value="">Todas</option>
            {foranias.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Cidade">
          <select name="cidade" className="campo" defaultValue={p.cidade ?? ''}>
            <option value="">Todas</option>
            {cidades.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Agrupar por">
          <select name="agrupar" className="campo" defaultValue={agrupar}>
            <option value="forania">Forania</option>
            <option value="cidade">Cidade</option>
          </select>
        </Campo>
        <button className="btn btn-sec">Atualizar</button>
        <BotaoImprimir />
      </form>

      <header className="flex items-center gap-4 border-b-2 border-azul-500 pb-4">
        <Brasao altura={90} />
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-500">Arquidiocese de São José do Rio Preto</p>
          <h1 className="font-serif text-3xl font-semibold text-azul-900">{titulo}</h1>
          <p className="text-sm text-slate-600">
            {[p.forania && `Forania ${p.forania}`, p.cidade].filter(Boolean).join(' · ') || 'Todas as paróquias e capelas'} · {NOME_DIA[evento].vespera} (
            {dataCurta(evento, 'vespera')}) e {NOME_DIA[evento].dia} ({dataCurta(evento, 'dia')})
          </p>
        </div>
      </header>

      {!horarios.length && <p className="mt-8 text-center text-slate-500">Nenhum horário publicado com esses filtros.</p>}

      {ordenadas.map(([secao, locais]) => (
        <section key={secao} className="mt-6 break-inside-avoid-page">
          <h2 className="mb-2 border-b border-slate-300 pb-1 font-serif text-xl text-azul-900">{secao}</h2>
          <div className="columns-1 gap-6 sm:columns-2 print:columns-2">
            {[...locais.values()]
              .sort((a, b) => a[0].local.cidade.localeCompare(b[0].local.cidade, 'pt-BR') || a[0].local.nome.localeCompare(b[0].local.nome, 'pt-BR'))
              .map((hs) => {
                const l = hs[0].local;
                return (
                  <div key={l.id} className="mb-3 break-inside-avoid text-sm">
                    <p className="font-bold">{l.nome}</p>
                    <p className="text-xs text-slate-600">
                      {agrupar === 'forania' ? `${l.cidade}` : ''}
                      {l.endereco && `${agrupar === 'forania' ? ' · ' : ''}${l.endereco}`}
                    </p>
                    {(['vespera', 'dia'] as const).map((d) => {
                      const doDia = hs.filter((h) => h.dia === d).sort((a, b) => a.hora.localeCompare(b.hora));
                      if (!doDia.length) return null;
                      return (
                        <p key={d}>
                          <span className="text-slate-600">{d === 'vespera' ? dataCurta(evento, 'vespera') : dataCurta(evento, 'dia')}:</span>{' '}
                          {doDia
                            .map((h) =>
                              [
                                formatarHora(h.hora),
                                h.marcadores.length ? `(${h.marcadores.map((m) => MARCADORES[m]).join(', ')})` : '',
                                h.transmitida ? '📡' : '',
                              ]
                                .filter(Boolean)
                                .join(' '),
                            )
                            .join(' · ')}
                        </p>
                      );
                    })}
                  </div>
                );
              })}
          </div>
        </section>
      ))}

      <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
        Horários informados pelas paróquias. Em caso de dúvida, confirme com a secretaria paroquial. 📡 = missa transmitida.
      </footer>
    </main>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{rotulo}</span>
      {children}
    </label>
  );
}
