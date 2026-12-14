import type { Metadata } from 'next';
import Link from 'next/link';
import { eAdmin } from '@/lib/admin-auth';
import { NOME_DIA, NOME_EVENTO, dataCurta, eventoAtual } from '@/lib/config';
import { compararVersoes, listarEnvios, listarParoquias, paroquiasQueEnviaram, versaoPublicada, type Mudanca } from '@/lib/dados';
import type { DadosEnvio, Envio, Local, Missa } from '@/lib/tipos';
import { formatarHora } from '@/lib/util';
import { aprovar, despublicar, rejeitar, sair } from './actions';
import Login from './Login';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Administração', robots: { index: false, follow: false } };

type Aba = 'pendentes' | 'publicados' | 'historico' | 'faltando';
const ABAS: { v: Aba; rotulo: string }[] = [
  { v: 'pendentes', rotulo: 'Aguardando aprovação' },
  { v: 'publicados', rotulo: 'Publicados' },
  { v: 'historico', rotulo: 'Histórico' },
  { v: 'faltando', rotulo: 'Ainda não enviaram' },
];

const dataHora = (s: string) =>
  new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

const rotuloMissa = (m: Missa) => `${NOME_EVENTO[m.evento]} – ${NOME_DIA[m.evento][m.dia]} (${dataCurta(m.evento, m.dia)}) ${formatarHora(m.hora)}`;

export default async function PaginaAdmin({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  if (!(await eAdmin())) return <Login />;
  const { aba: abaPedida } = await searchParams;
  const aba: Aba = ABAS.find((a) => a.v === abaPedida)?.v ?? 'pendentes';

  const [pendentes, publicados] = await Promise.all([listarEnvios(['pendente']), listarEnvios(['aprovado'])]);

  return (
    <main className="min-h-dvh bg-noite-950">
      <header className="border-b border-white/10 bg-noite-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
          <h1 className="font-serif text-xl">Administração · Natal e Ano Novo</h1>
          <div className="ml-auto flex flex-wrap gap-2 text-sm">
            <Link className="btn btn-sec" href="/?visao=natal" target="_blank">
              Ver página de Natal
            </Link>
            <Link className="btn btn-sec" href="/?visao=ano_novo" target="_blank">
              Ver página de Ano Novo
            </Link>
            <Link className="btn btn-sec" href="/cadastro" target="_blank">
              Formulário
            </Link>
            <form action={sair}>
              <button className="btn btn-sec">Sair</button>
            </form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
          {ABAS.map((a) => (
            <Link
              key={a.v}
              href={`/admin?aba=${a.v}`}
              className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm ${aba === a.v ? 'border-ouro-500 text-ouro-300' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
            >
              {a.rotulo}
              {a.v === 'pendentes' && pendentes.length > 0 && (
                <span className="ml-2 rounded-full bg-vinho-500 px-2 py-0.5 text-xs text-white">{pendentes.length}</span>
              )}
              {a.v === 'publicados' && <span className="ml-2 text-xs text-slate-500">{publicados.length}</span>}
            </Link>
          ))}
        </nav>
      </header>

      <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
        <p className="text-sm text-slate-400">
          Página pública mostrando agora: <strong className="text-slate-200">{NOME_EVENTO[eventoAtual()]}</strong> (troca para Ano Novo em 26/12 às 0h).
        </p>
        {aba === 'pendentes' && <ListaPendentes envios={pendentes} />}
        {aba === 'publicados' && <ListaSimples envios={publicados} publicados />}
        {aba === 'historico' && <ListaSimples envios={await listarEnvios(['rejeitado', 'substituido'])} />}
        {aba === 'faltando' && <Faltando />}
      </div>
    </main>
  );
}

async function ListaPendentes({ envios }: { envios: (Envio & { paroquia: Local })[] }) {
  if (!envios.length) return <Vazio texto="Nenhum envio aguardando aprovação." />;
  // várias versões pendentes da mesma paróquia: avisa que só a mais recente importa
  const contagem = new Map<number, number>();
  for (const e of envios) contagem.set(e.paroquia_id, (contagem.get(e.paroquia_id) ?? 0) + 1);
  const publicadas = new Map<number, DadosEnvio>();
  for (const id of new Set(envios.map((e) => e.paroquia_id))) publicadas.set(id, await versaoPublicada(id));

  const vistos = new Set<number>();
  return (
    <>
      {envios.map((e) => {
        const maisRecente = !vistos.has(e.paroquia_id);
        vistos.add(e.paroquia_id);
        const antes = publicadas.get(e.paroquia_id)!;
        const mudancas = compararVersoes(antes, e.dados);
        return (
          <article key={e.id} className={`vidro rounded-2xl p-5 ${maisRecente ? '' : 'opacity-60'}`}>
            <Cabecalho envio={e} />
            {!maisRecente && (
              <p className="mt-3 rounded-lg bg-white/5 p-2 text-xs text-slate-300">
                Há um envio mais novo desta paróquia acima. Ao aprovar o mais novo, este é descartado automaticamente.
              </p>
            )}
            {(contagem.get(e.paroquia_id) ?? 0) > 1 && maisRecente && (
              <p className="mt-3 text-xs text-ouro-300">Esta paróquia enviou {contagem.get(e.paroquia_id)} versões. Esta é a mais recente.</p>
            )}

            <div className="mt-4">
              <h3 className="text-sm font-semibold text-slate-300">
                {antes.locais.length ? 'Alterações em relação ao que está publicado' : 'Primeiro envio desta paróquia'}
              </h3>
              {antes.locais.length > 0 && <Mudancas lista={mudancas} />}
            </div>

            <details className="mt-4" open={!antes.locais.length}>
              <summary className="cursor-pointer text-sm text-ouro-300">Ver todos os horários deste envio</summary>
              <TabelaHorarios dados={e.dados} />
            </details>

            {e.observacao_geral && (
              <p className="mt-4 rounded-xl bg-white/5 p-3 text-sm">
                <span className="font-semibold">Observação geral:</span> {e.observacao_geral}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
              <form action={aprovar}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn bg-pinho-500 text-white hover:bg-pinho-600">Aprovar e publicar</button>
              </form>
              <form action={rejeitar} className="flex flex-1 flex-wrap gap-2">
                <input type="hidden" name="id" value={e.id} />
                <input name="motivo" className="campo min-w-48 flex-1" placeholder="Motivo da rejeição (opcional, uso interno)" maxLength={500} />
                <button className="btn btn-sec text-red-200">Rejeitar</button>
              </form>
            </div>
          </article>
        );
      })}
    </>
  );
}

function ListaSimples({ envios, publicados }: { envios: (Envio & { paroquia: Local })[]; publicados?: boolean }) {
  if (!envios.length) return <Vazio texto="Nada por aqui ainda." />;
  return (
    <>
      {envios.map((e) => (
        <article key={e.id} className="vidro rounded-2xl p-5">
          <Cabecalho envio={e} />
          {e.motivo && <p className="mt-2 text-sm text-slate-400">Motivo: {e.motivo}</p>}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-ouro-300">Ver horários</summary>
            <TabelaHorarios dados={e.dados} />
          </details>
          <div className="mt-4 flex gap-2">
            {publicados ? (
              <form action={despublicar}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn btn-sec text-red-200">Tirar do ar</button>
              </form>
            ) : (
              <form action={aprovar}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn btn-sec">Publicar esta versão</button>
              </form>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

async function Faltando() {
  const [{ paroquias }, enviaram] = await Promise.all([listarParoquias(), paroquiasQueEnviaram()]);
  const faltam = paroquias.filter((p) => !enviaram.has(p.id));
  if (!faltam.length) return <Vazio texto="Todas as paróquias já enviaram horários." />;
  return (
    <div className="vidro overflow-x-auto rounded-2xl">
      <p className="p-4 text-sm text-slate-400">
        {faltam.length} de {paroquias.length} paróquias ainda não enviaram.
      </p>
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-400">
          <tr>
            <th className="px-4 py-2">Paróquia</th>
            <th className="px-4 py-2">Cidade</th>
            <th className="px-4 py-2">Forania</th>
            <th className="px-4 py-2">Telefone</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {faltam.map((p) => (
            <tr key={p.id}>
              <td className="px-4 py-2">{p.nome}</td>
              <td className="px-4 py-2 text-slate-300">{p.cidade}</td>
              <td className="px-4 py-2 text-slate-300">{p.forania}</td>
              <td className="px-4 py-2 text-slate-300">{p.telefone}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cabecalho({ envio }: { envio: Envio & { paroquia: Local } }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="font-serif text-lg font-semibold">{envio.paroquia.nome}</h2>
        <p className="text-sm text-slate-400">
          {envio.paroquia.cidade} · Forania {envio.paroquia.forania}
        </p>
      </div>
      <div className="text-right text-sm">
        <p className="text-slate-300">
          {envio.responsavel} · {envio.contato}
        </p>
        <p className="text-xs text-slate-500">
          Enviado em {dataHora(envio.criado_em)}
          {envio.revisado_em && ` · revisado em ${dataHora(envio.revisado_em)}`}
        </p>
      </div>
    </div>
  );
}

function Mudancas({ lista }: { lista: Mudanca[] }) {
  if (!lista.length) return <p className="mt-2 text-sm text-slate-400">Nenhuma alteração: igual ao publicado.</p>;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {lista.map((m, i) => (
        <li key={i} className="flex gap-2">
          {m.tipo === 'adicionada' && <span className="w-20 shrink-0 font-semibold text-emerald-300">+ novo</span>}
          {m.tipo === 'removida' && <span className="w-20 shrink-0 font-semibold text-red-300">− retirado</span>}
          {m.tipo === 'alterada' && <span className="w-20 shrink-0 font-semibold text-ouro-300">~ alterado</span>}
          {m.tipo === 'endereco' && <span className="w-20 shrink-0 font-semibold text-sky-300">endereço</span>}
          <span>
            <strong>{m.local}</strong>:{' '}
            {m.tipo === 'endereco' ? (
              <>
                <s className="text-slate-500">{m.antes || '(vazio)'}</s> → {m.depois}
              </>
            ) : m.tipo === 'alterada' ? (
              <>
                {rotuloMissa(m.depois)} — {descreverDetalhes(m.antes)} → {descreverDetalhes(m.depois)}
              </>
            ) : (
              <>
                {rotuloMissa(m.missa)}
                {descreverDetalhes(m.missa) !== 'sem observação' && ` (${descreverDetalhes(m.missa)})`}
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function descreverDetalhes(m: Missa): string {
  const partes = [];
  if (m.transmitida) partes.push(`transmitida${m.link_transmissao ? `: ${m.link_transmissao}` : ''}`);
  if (m.observacao) partes.push(`"${m.observacao}"`);
  return partes.join(', ') || 'sem observação';
}

function TabelaHorarios({ dados }: { dados: DadosEnvio }) {
  return (
    <div className="mt-3 space-y-3">
      {dados.locais.map((l, i) => (
        <div key={i} className="rounded-xl border border-white/10 p-3">
          <p className="font-semibold">
            {l.nome} {l.local_id === null && <span className="ml-1 rounded bg-sky-400/20 px-1.5 text-xs text-sky-200">local novo</span>}
          </p>
          {l.endereco && <p className="text-xs text-slate-400">{l.endereco}</p>}
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {l.missas.map((m, j) => (
              <li key={j}>
                {rotuloMissa(m)}
                {m.transmitida && ' 📡'}
                {m.observacao && <span className="text-slate-400"> — {m.observacao}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Vazio({ texto }: { texto: string }) {
  return <div className="vidro rounded-2xl p-10 text-center text-slate-400">{texto}</div>;
}
