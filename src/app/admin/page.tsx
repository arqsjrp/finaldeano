import type { Metadata } from 'next';
import Link from 'next/link';
import { DatabaseBackup, FileSpreadsheet, Pencil, Printer, Trash2 } from 'lucide-react';
import BotaoAtualizar from '@/components/BotaoAtualizar';
import { listarAtividades, type Atividade } from '@/lib/atividades';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import BotaoConfirmar from './BotaoConfirmar';
import BotaoCopiar from './BotaoCopiar';
import AlertaPendentes from './AlertaPendentes';
import { eAdmin } from '@/lib/admin-auth';
import { NOME_DIA, NOME_EVENTO, dataCurta, eventoAtual } from '@/lib/config';
import { aplicarAlteracoes, type Alteracao } from '@/lib/alteracoes';
import { listarEnvios, listarParoquias, paroquiasQueEnviaram, versaoPublicada } from '@/lib/dados';
import { MARCADORES, type DadosEnvio, type Envio, type Local, type Missa } from '@/lib/tipos';
import { formatarHora } from '@/lib/util';
import { aprovar, despublicar, excluirEnvio, rejeitar, sair } from './actions';
import Login from './Login';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Administração', robots: { index: false, follow: false } };

type Aba = 'pendentes' | 'publicados' | 'antigos' | 'faltando' | 'historico';
const ABAS: { v: Aba; rotulo: string }[] = [
  { v: 'pendentes', rotulo: 'Aguardando aprovação' },
  { v: 'publicados', rotulo: 'Publicados' },
  { v: 'antigos', rotulo: 'Rejeitados/antigos' },
  { v: 'faltando', rotulo: 'Ainda não enviaram' },
  { v: 'historico', rotulo: 'Histórico (registro de tudo)' },
];

const CATEGORIAS: { v: string; rotulo: string; cor: string }[] = [
  { v: 'envio', rotulo: 'Envios', cor: 'bg-azul-50 text-azul-700' },
  { v: 'horarios', rotulo: 'Horários', cor: 'bg-emerald-50 text-emerald-700' },
  { v: 'paroquia', rotulo: 'Paróquias', cor: 'bg-dourado-300/30 text-amber-800' },
  { v: 'capela', rotulo: 'Capelas', cor: 'bg-vinho-50 text-vinho-600' },
  { v: 'forania', rotulo: 'Foranias', cor: 'bg-sky-50 text-sky-800' },
];

/** Link do WhatsApp com a mensagem pronta. Aceita (17) 3264-1144, 17 99999-9999 etc. */
function linkWhatsApp(telefone: string, texto: string): string | null {
  let n = (telefone ?? '').replace(/\D/g, '');
  if (n.startsWith('0')) n = n.slice(1);
  if (n.length === 10 || n.length === 11) n = `55${n}`;
  if (n.length < 12) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

const dataHora = (s: string) =>
  new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

const rotuloMissa = (m: Missa) => `${NOME_EVENTO[m.evento]} – ${NOME_DIA[m.evento][m.dia]} (${dataCurta(m.evento, m.dia)}) ${formatarHora(m.hora)}`;

export default async function PaginaAdmin({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; categoria?: string; q?: string }>;
}) {
  if (!(await eAdmin())) return <Login />;
  const { aba: abaPedida, categoria, q } = await searchParams;
  const aba: Aba = ABAS.find((a) => a.v === abaPedida)?.v ?? 'pendentes';

  const [pendentes, publicados] = await Promise.all([listarEnvios(['pendente']), listarEnvios(['aprovado'])]);

  return (
    <main className="min-h-dvh bg-creme-50">
      <Suspense>
        <AlertaPendentes inicial={pendentes.length} />
      </Suspense>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
          <h1 className="font-serif text-xl">Administração · Natal e Ano Novo</h1>
          <div className="ml-auto flex flex-wrap gap-2 text-sm">
            <Link className="btn btn-sec" href="/?visao=natal" target="_blank">
              Ver página de Natal
            </Link>
            <Link className="btn btn-sec" href="/?visao=ano_novo" target="_blank">
              Ver página de Ano Novo
            </Link>
            <Link className="btn btn-ouro" href="/admin/editar">
              <Pencil className="h-4 w-4" /> Editar uma paróquia
            </Link>
            <Link className="btn btn-sec" href="/admin/locais">
              Paróquias e capelas
            </Link>
            <Link className="btn btn-sec" href="/admin/foranias">
              Foranias
            </Link>
            <Link className="btn btn-sec" href="/cadastro" target="_blank">
              Formulário
            </Link>
            <a className="btn btn-sec" href="/api/admin/exportar?evento=todos">
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </a>
            <Link className="btn btn-sec" href="/imprimir" target="_blank">
              <Printer className="h-4 w-4" /> Imprimir lista
            </Link>
            <a className="btn btn-sec" href="/api/admin/backup" title="Baixa um arquivo com todos os dados do banco">
              <DatabaseBackup className="h-4 w-4" /> Cópia de segurança
            </a>
            <BotaoAtualizar />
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
              className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm ${aba === a.v ? 'border-azul-500 text-azul-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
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
        <p className="text-sm text-slate-500">
          Página pública mostrando agora: <strong className="text-slate-800">{NOME_EVENTO[eventoAtual()]}</strong> (troca para Ano Novo em 26/12 às 0h).
        </p>
        {aba === 'pendentes' && <ListaPendentes envios={pendentes} />}
        {aba === 'publicados' && <ListaSimples envios={publicados} publicados />}
        {aba === 'antigos' && <ListaSimples envios={await listarEnvios(['rejeitado', 'substituido'])} />}
        {aba === 'faltando' && <Faltando />}
        {aba === 'historico' && <Historico categoria={categoria} q={q} />}
      </div>
    </main>
  );
}

async function ListaPendentes({ envios }: { envios: (Envio & { paroquia: Local })[] }) {
  if (!envios.length) return <Vazio texto="Nenhum envio aguardando aprovação." />;
  // envios que já foram corrigidos por um envio mais novo
  const corrigidos = new Set(envios.map((e) => e.origem_envio_id).filter(Boolean));
  const publicadas = new Map<number, DadosEnvio>();
  for (const id of new Set(envios.map((e) => e.paroquia_id))) publicadas.set(id, await versaoPublicada(id));

  return (
    <>
      {envios.map((e) => {
        const antes = publicadas.get(e.paroquia_id)!;
        const alts = e.alteracoes ?? [];
        const corrigido = corrigidos.has(e.id);
        return (
          <article key={e.id} className={`vidro rounded-2xl p-5 ${corrigido ? 'opacity-60' : ''}`}>
            <Cabecalho envio={e} />
            {corrigido && (
              <p className="mt-3 rounded-lg bg-slate-100 p-2 text-xs text-slate-600">
                A paróquia corrigiu este envio depois (envio mais novo, acima). Ao aprovar o mais novo, este é descartado automaticamente.
              </p>
            )}

            <div className="mt-4">
              <h3 className="text-sm font-semibold text-slate-600">
                {antes.locais.length ? 'O que a paróquia quer mudar' : 'Primeiro envio desta paróquia'}
                <span className="ml-2 font-normal text-slate-500">(o restante do que já está publicado continua igual)</span>
              </h3>
              <Mudancas lista={alts} />
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-azul-700">Ver como a paróquia ficará no site depois de aprovar</summary>
              <TabelaHorarios dados={aplicarAlteracoes(antes, alts)} />
            </details>

            {e.observacao_geral && (
              <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm">
                <span className="font-semibold">Observação geral:</span> {e.observacao_geral}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
              <form action={aprovar}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn bg-pinho-500 text-white hover:bg-pinho-600">Aprovar e publicar</button>
              </form>
              {!corrigido && (
                <Link className="btn btn-sec" href={`/admin/editar?paroquia=${e.paroquia_id}`}>
                  <Pencil className="h-4 w-4" /> Editar antes de publicar
                </Link>
              )}
              <form action={rejeitar} className="flex flex-1 flex-wrap gap-2">
                <input type="hidden" name="id" value={e.id} />
                <input name="motivo" className="campo min-w-48 flex-1" placeholder="Motivo da rejeição (opcional, uso interno)" maxLength={500} />
                <button className="btn btn-sec text-red-700">Rejeitar</button>
              </form>
              <BotaoConfirmar
                acao={excluirEnvio}
                campos={{ id: e.id }}
                mensagem={`Apagar de vez este envio da ${e.paroquia.nome}? Use só para testes ou envios duplicados. Não dá para desfazer.`}
              >
                <Trash2 className="h-4 w-4" /> Excluir
              </BotaoConfirmar>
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
          {e.motivo && <p className="mt-2 text-sm text-slate-500">Motivo: {e.motivo}</p>}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-azul-700">Ver alterações deste envio</summary>
            <Mudancas lista={e.alteracoes ?? []} />
          </details>
          <div className="mt-4 flex flex-wrap gap-2">
            {publicados && (
              <Link className="btn btn-ouro" href={`/admin/editar?paroquia=${e.paroquia_id}`}>
                <Pencil className="h-4 w-4" /> Editar horários desta paróquia
              </Link>
            )}
            {publicados ? (
              <form action={despublicar}>
                <input type="hidden" name="paroquia_id" value={e.paroquia_id} />
                <button className="btn btn-sec text-red-700">Tirar do ar todos os horários desta paróquia</button>
              </form>
            ) : (
              <form action={aprovar}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn btn-sec">Aplicar estas alterações</button>
              </form>
            )}
            <BotaoConfirmar
              acao={excluirEnvio}
              campos={{ id: e.id }}
              mensagem={
                publicados
                  ? `Apagar de vez este envio da ${e.paroquia.nome}? Os horários que ele publicou saem do site. Não dá para desfazer.`
                  : `Apagar de vez este envio da ${e.paroquia.nome}? Não dá para desfazer.`
              }
            >
              <Trash2 className="h-4 w-4" /> Excluir envio
            </BotaoConfirmar>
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

  const h = await headers();
  const urlCadastro = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}/cadastro`;
  const natal = eventoAtual() === 'natal';
  const mensagem = (nome?: string) =>
    `Olá! A Arquidiocese de São José do Rio Preto está reunindo os horários das missas de ${natal ? 'Natal e Ano Novo' : 'Ano Novo'} para divulgar no site.\n\n` +
    `Por favor, informe os horários${nome ? ` da ${nome}` : ' da sua paróquia'} e das capelas neste link:\n${urlCadastro}\n\n` +
    'Leva poucos minutos e pode ser corrigido depois. Obrigado e feliz Natal!';

  return (
    <div className="vidro overflow-x-auto rounded-2xl">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <p className="flex-1 text-sm text-slate-500">
          {faltam.length} de {paroquias.length} paróquias ainda não enviaram. “Lembrar no WhatsApp” abre a conversa com a mensagem pronta.
        </p>
        <BotaoCopiar texto={mensagem()} rotulo="Copiar mensagem para grupos" />
      </div>
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-2">Paróquia</th>
            <th className="px-4 py-2">Cidade</th>
            <th className="px-4 py-2">Forania</th>
            <th className="px-4 py-2">Telefone</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {faltam.map((p) => (
            <tr key={p.id}>
              <td className="px-4 py-2">{p.nome}</td>
              <td className="px-4 py-2 text-slate-600">{p.cidade}</td>
              <td className="px-4 py-2 text-slate-600">{p.forania}</td>
              <td className="px-4 py-2 text-slate-600">{p.telefone}</td>
              <td className="px-4 py-2">
                <div className="flex flex-wrap justify-end gap-x-4 gap-y-1">
                  {linkWhatsApp(p.telefone, mensagem(p.nome)) && (
                    <a
                      className="font-medium text-pinho-600 hover:underline"
                      href={linkWhatsApp(p.telefone, mensagem(p.nome))!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Lembrar no WhatsApp
                    </a>
                  )}
                  <Link className="text-azul-700 hover:underline" href={`/admin/editar?paroquia=${p.id}`}>
                    Cadastrar horários
                  </Link>
                </div>
              </td>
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
        <p className="text-sm text-slate-500">
          {envio.paroquia.cidade} · Forania {envio.paroquia.forania}
        </p>
      </div>
      <div className="text-right text-sm">
        <p className="text-slate-600">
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

function Mudancas({ lista }: { lista: Alteracao[] }) {
  if (!lista.length) return <p className="mt-2 text-sm text-slate-500">Nenhuma alteração.</p>;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {lista.map((m, i) => (
        <li key={i} className="flex gap-2">
          {m.tipo === 'adicionada' && <span className="w-20 shrink-0 font-semibold text-emerald-700">+ novo</span>}
          {m.tipo === 'removida' && <span className="w-20 shrink-0 font-semibold text-red-600">− retirado</span>}
          {m.tipo === 'alterada' && <span className="w-20 shrink-0 font-semibold text-azul-700">~ alterado</span>}
          {m.tipo === 'endereco' && <span className="w-20 shrink-0 font-semibold text-sky-700">endereço</span>}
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
  if (m.marcadores?.length) partes.push(m.marcadores.map((x) => MARCADORES[x] ?? x).join(', '));
  if (m.observacao) partes.push(`"${m.observacao}"`);
  return partes.join(', ') || 'sem observação';
}

function TabelaHorarios({ dados }: { dados: DadosEnvio }) {
  return (
    <div className="mt-3 space-y-3">
      {dados.locais.map((l, i) => (
        <div key={i} className="rounded-xl border border-slate-200 p-3">
          <p className="font-semibold">
            {l.nome} {l.local_id === null && <span className="ml-1 rounded bg-sky-100 px-1.5 text-xs text-sky-800">local novo</span>}
          </p>
          {l.endereco && <p className="text-xs text-slate-500">{l.endereco}</p>}
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {l.missas.map((m, j) => (
              <li key={j}>
                {rotuloMissa(m)}
                {m.transmitida && ' 📡'}
                {m.observacao && <span className="text-slate-500"> — {m.observacao}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

async function Historico({ categoria, q }: { categoria?: string; q?: string }) {
  const cat = CATEGORIAS.some((c) => c.v === categoria) ? categoria : undefined;
  const busca = (q ?? '').slice(0, 100);
  let atividades: Atividade[] = [];
  let erro = '';
  try {
    atividades = await listarAtividades({ categoria: cat, q: busca || undefined, limite: 500 });
  } catch {
    erro = 'O registro de atividades ainda não foi ativado no banco (falta rodar supabase/atualizacao-4.sql).';
  }
  const cor = (c: string) => CATEGORIAS.find((x) => x.v === c);

  // agrupa por dia para facilitar a leitura
  const dias = new Map<string, Atividade[]>();
  for (const a of atividades) {
    const d = new Date(a.criado_em).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' });
    dias.set(d, [...(dias.get(d) ?? []), a]);
  }

  return (
    <div className="space-y-4">
      <form className="vidro flex flex-wrap items-end gap-2 p-4" action="/admin">
        <input type="hidden" name="aba" value="historico" />
        <label className="block min-w-48 flex-1">
          <span className="mb-1 block text-xs font-medium text-slate-500">Buscar no registro</span>
          <input name="q" className="campo" defaultValue={busca} placeholder="Nome da paróquia, capela, responsável…" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Tipo</span>
          <select name="categoria" className="campo w-44" defaultValue={cat ?? ''}>
            <option value="">Tudo</option>
            {CATEGORIAS.map((c) => (
              <option key={c.v} value={c.v}>
                {c.rotulo}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-ouro">Filtrar</button>
        {(cat || busca) && (
          <Link className="btn btn-sec" href="/admin?aba=historico">
            Limpar
          </Link>
        )}
      </form>

      {erro && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {!erro && !atividades.length && <Vazio texto="Nenhuma atividade registrada ainda." />}
      {atividades.length === 500 && <p className="text-xs text-slate-500">Mostrando as 500 mais recentes. Use a busca para encontrar registros mais antigos.</p>}

      {[...dias.entries()].map(([dia, lista]) => (
        <section key={dia} className="vidro p-5">
          <h3 className="font-serif text-base capitalize text-azul-900">{dia}</h3>
          <ul className="mt-2 divide-y divide-slate-100">
            {lista.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className="w-12 shrink-0 font-mono text-xs leading-5 text-slate-500">
                  {new Date(a.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                </span>
                <span className={`h-fit shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${cor(a.categoria)?.cor ?? 'bg-slate-100'}`}>
                  {cor(a.categoria)?.rotulo ?? a.categoria}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-slate-800">{a.descricao}</p>
                  <p className="text-xs text-slate-500">por {a.autor}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Vazio({ texto }: { texto: string }) {
  return <div className="vidro rounded-2xl p-10 text-center text-slate-500">{texto}</div>;
}
