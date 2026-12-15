'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Copy, Loader2, MapPin, Plus, Radio, Search, Trash2 } from 'lucide-react';
import { BLOCOS, NOME_DIA, NOME_EVENTO, dataCurta, eventoAtual, type Dia, type Evento } from '@/lib/config';
import type { ParoquiaComCapelas } from '@/lib/dados';
import { MARCADORES, type DadosEnvio, type Local, type Marcador, type Missa } from '@/lib/tipos';
import { normalizar } from '@/lib/util';

type MissaForm = Missa & { k: string };
type LocalForm = {
  k: string;
  local_id: number | null;
  tipo: 'paroquia' | 'capela';
  nome: string;
  endereco: string;
  missas: MissaForm[];
  aberto: boolean;
};

let seq = 0;
const novaChave = () => `k${++seq}`;
const missaVazia = (evento: Evento, dia: Dia): MissaForm => ({
  k: novaChave(),
  evento,
  dia,
  hora: '',
  transmitida: false,
  link_transmissao: '',
  observacao: '',
  marcadores: [],
});

function montarLocais(p: ParoquiaComCapelas, versao: DadosEnvio, todos: Local[]): LocalForm[] {
  const base: LocalForm[] = [p, ...p.capelas].map((l) => ({
    k: novaChave(),
    local_id: l.id,
    tipo: l.tipo,
    nome: l.nome,
    endereco: l.endereco,
    missas: [],
    aberto: l.id === p.id,
  }));
  for (const lv of versao.locais) {
    let alvo = lv.local_id ? base.find((b) => b.local_id === lv.local_id) : undefined;
    if (!alvo) {
      const existente = lv.local_id ? todos.find((t) => t.id === lv.local_id) : undefined;
      alvo = {
        k: novaChave(),
        local_id: lv.local_id,
        tipo: existente?.tipo ?? 'capela',
        nome: lv.nome,
        endereco: lv.endereco,
        missas: [],
        aberto: false,
      };
      base.push(alvo);
    }
    if (lv.endereco) alvo.endereco = lv.endereco;
    alvo.missas = lv.missas.map((m) => ({ ...m, marcadores: m.marcadores ?? [], k: novaChave() }));
    alvo.aberto = true;
  }
  return base;
}

export default function FormCadastro({
  paroquias,
  capelasSemVinculo,
  admin = false,
  paroquiaInicialId,
}: {
  paroquias: ParoquiaComCapelas[];
  capelasSemVinculo: Local[];
  /** modo administrador: salva e publica na hora, sem pedir responsável */
  admin?: boolean;
  paroquiaInicialId?: number;
}) {
  const [busca, setBusca] = useState('');
  const [paroquia, setParoquia] = useState<ParoquiaComCapelas | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [locais, setLocais] = useState<LocalForm[]>([]);
  const [responsavel, setResponsavel] = useState('');
  const [contato, setContato] = useState('');
  const [obsGeral, setObsGeral] = useState('');
  const [site, setSite] = useState(''); // armadilha para robôs
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [origemEnvio, setOrigemEnvio] = useState<string | null>(null);

  // a partir de 26/12 as paróquias só informam o Ano Novo (o Natal já passou); o admin continua vendo os dois
  const eventosVisiveis: Evento[] = admin || eventoAtual() === 'natal' ? ['natal', 'ano_novo'] : ['ano_novo'];

  const todosLocais = useMemo(() => [...paroquias.flatMap((p) => [p, ...p.capelas]), ...capelasSemVinculo], [paroquias, capelasSemVinculo]);

  // admin: abre direto na paróquia escolhida (/admin/editar?paroquia=ID)
  useEffect(() => {
    const p = paroquiaInicialId ? paroquias.find((x) => x.id === paroquiaInicialId) : undefined;
    if (p) escolher(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paroquiaInicialId]);

  const filtradas = useMemo(() => {
    const t = normalizar(busca.trim());
    if (!t) return paroquias;
    return paroquias.filter((p) => t.split(/\s+/).every((x) => normalizar(`${p.nome} ${p.cidade} ${p.forania ?? ''}`).includes(x)));
  }, [busca, paroquias]);

  async function escolher(p: ParoquiaComCapelas) {
    setParoquia(p);
    setCarregando(true);
    setErro(null);
    setAviso(null);
    setEnviado(false);
    try {
      const r = await fetch(`/api/cadastro/${p.id}`, { cache: 'no-store' });
      const v = await r.json();
      setLocais(montarLocais(p, v.dados ?? { locais: [] }, todosLocais));
      setObsGeral(v.observacao_geral ?? '');
      setOrigemEnvio(v.envio_id ?? null);
      if (v.origem !== 'vazio') {
        const quando = v.enviado_em ? new Date(v.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
        if (admin) {
          setAviso(
            v.origem === 'pendente'
              ? `Esta paróquia tem um envio${quando ? ` de ${quando}` : ''} aguardando aprovação, e o formulário foi preenchido com ele. Ao salvar, esse envio é publicado junto com as suas correções.`
              : 'Os horários abaixo são os que estão publicados. Ao salvar, as mudanças vão direto para o site.',
          );
        } else {
          setAviso(
            (v.origem === 'pendente'
              ? `Esta paróquia já enviou horários${quando ? ` em ${quando}` : ''}, que ainda aguardam aprovação. O formulário foi preenchido com eles.`
              : 'Os horários abaixo já estão publicados.') +
              ' Corrija ou acrescente só o que precisar: o que você não mexer continua como está.',
          );
        }
      }
    } catch {
      setOrigemEnvio(null);
      setLocais(montarLocais(p, { locais: [] }, todosLocais));
    } finally {
      setCarregando(false);
    }
    setTimeout(() => document.getElementById('locais')?.scrollIntoView({ behavior: 'smooth' }), 50);
  }

  const atualizarLocal = (k: string, f: (l: LocalForm) => LocalForm) => setLocais((ls) => ls.map((l) => (l.k === k ? f(l) : l)));
  const atualizarMissa = (lk: string, mk: string, campos: Partial<Missa>) =>
    atualizarLocal(lk, (l) => ({ ...l, missas: l.missas.map((m) => (m.k === mk ? { ...m, ...campos } : m)) }));

  function copiarNatalParaAnoNovo(lk: string) {
    atualizarLocal(lk, (l) => {
      const natal = l.missas.filter((m) => m.evento === 'natal' && m.hora);
      const semAnoNovo = l.missas.filter((m) => m.evento !== 'ano_novo');
      return {
        ...l,
        missas: [
          ...semAnoNovo,
          ...natal.map((m) => ({
            ...m,
            k: novaChave(),
            evento: 'ano_novo' as const,
            observacao: '',
            marcadores: m.marcadores.filter((x) => x !== 'missa_galo'),
          })),
        ],
      };
    });
  }

  /** local digitado pela paróquia (não existe no cadastro) */
  function adicionarLocal() {
    if (!paroquia || novoNome.trim().length < 3) return;
    setLocais((ls) => [
      ...ls,
      { k: novaChave(), local_id: null, tipo: 'capela', nome: novoNome.trim(), endereco: '', missas: [missaVazia('natal', 'vespera')], aberto: true },
    ]);
    setNovoNome('');
  }

  /** capela que ainda não tem paróquia definida e que a paróquia diz ser sua */
  function adicionarCapela(c: Local) {
    setLocais((ls) => [
      ...ls,
      { k: novaChave(), local_id: c.id, tipo: 'capela', nome: c.nome, endereco: c.endereco, missas: [missaVazia('natal', 'vespera')], aberto: true },
    ]);
  }

  const capelasDisponiveis = capelasSemVinculo
    .filter((c) => !locais.some((l) => l.local_id === c.id))
    .sort((a, b) => Number(b.cidade === paroquia?.cidade) - Number(a.cidade === paroquia?.cidade) || a.nome.localeCompare(b.nome, 'pt-BR'));

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!paroquia) return;
    setErro(null);
    const semHora = locais.some((l) => l.missas.some((m) => !m.hora));
    if (semHora) return setErro('Há horários sem a hora preenchida. Preencha ou remova.');
    const semLink = locais.some((l) => l.missas.some((m) => m.link_transmissao && !/^https?:\/\//i.test(m.link_transmissao)));
    if (semLink) return setErro('Os links de transmissão devem começar com http:// ou https://');

    setEnviando(true);
    try {
      const r = await fetch(admin ? '/api/admin/salvar' : '/api/cadastro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paroquia_id: paroquia.id,
          responsavel,
          contato,
          observacao_geral: obsGeral,
          origem_envio_id: origemEnvio,
          site,
          dados: {
            locais: locais.map((l) => ({
              local_id: l.local_id,
              nome: l.nome,
              endereco: l.endereco.trim(),
              missas: l.missas
                .map(({ k, ...m }) => ({ ...m, link_transmissao: m.transmitida ? m.link_transmissao.trim() : '', observacao: m.observacao.trim() }))
                .sort((a, b) => `${a.evento}${a.dia}${a.hora}`.localeCompare(`${b.evento}${b.dia}${b.hora}`)),
            })),
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || 'Não foi possível enviar.');
      setEnviado(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível enviar.');
    } finally {
      setEnviando(false);
    }
  }

  if (enviado && paroquia) {
    return (
      <div className="vidro mt-8 rounded-2xl p-8 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-pinho-500 text-white">
          <Check className="h-7 w-7" />
        </div>
        <h2 className="mt-4 font-serif text-2xl">{admin ? 'Alterações publicadas!' : 'Horários enviados!'}</h2>
        <p className="mt-2 text-slate-600">
          {admin ? (
            <>
              Os horários da <strong>{paroquia.nome}</strong> já estão atualizados no site.
            </>
          ) : (
            <>
              Recebemos os horários da <strong>{paroquia.nome}</strong>. Eles serão publicados depois da conferência. Se precisar
              corrigir algo, envie de novo a qualquer momento.
            </>
          )}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {admin && (
            <a className="btn btn-sec" href="/admin">
              Voltar para a administração
            </a>
          )}
          <button className="btn btn-sec" onClick={() => escolher(paroquia)}>
            {admin ? 'Editar de novo' : 'Corrigir este envio'}
          </button>
          <button
            className="btn btn-ouro"
            onClick={() => {
              setParoquia(null);
              setEnviado(false);
              setLocais([]);
              setBusca('');
            }}
          >
            {admin ? 'Editar outra paróquia' : 'Cadastrar outra paróquia'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="mt-8 space-y-6">
      {/* 1. Paróquia */}
      <section className="vidro rounded-2xl p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-serif text-xl">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-azul-500 text-sm font-bold text-white">1</span>
          Paróquia
        </h2>
        {paroquia ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-azul-200 bg-azul-50 p-4">
            <div>
              <p className="font-semibold">{paroquia.nome}</p>
              <p className="text-sm text-slate-500">
                {paroquia.cidade} · Forania {paroquia.forania}
              </p>
            </div>
            <button type="button" className="btn btn-sec" onClick={() => setParoquia(null)}>
              Trocar
            </button>
          </div>
        ) : (
          <>
            <label className="relative mt-4 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                className="campo pl-9"
                placeholder="Digite o nome da paróquia ou da cidade"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                autoFocus
              />
            </label>
            {/* no celular a lista rola junto com a página (sem rolagem dentro da caixa) */}
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 sm:max-h-96 sm:overflow-y-auto">
              {filtradas.map((p) => (
                <li key={p.id}>
                  <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-100" onClick={() => escolher(p)}>
                    <span className="font-medium">{p.nome}</span>
                    <span className="block text-xs text-slate-500">
                      {p.cidade} · Forania {p.forania} · {p.capelas.length} {p.capelas.length === 1 ? 'capela' : 'capelas'}
                    </span>
                  </button>
                </li>
              ))}
              {!filtradas.length && <li className="px-4 py-3 text-sm text-slate-500">Nenhuma paróquia encontrada.</li>}
            </ul>
          </>
        )}
      </section>

      {paroquia && carregando && (
        <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Carregando…
        </div>
      )}

      {paroquia && !carregando && (
        <>
          {/* 2. Horários */}
          <section id="locais" className="space-y-4">
            <h2 className="flex items-center gap-2 font-serif text-xl">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-azul-500 text-sm font-bold text-white">2</span>
              Horários das missas
            </h2>
            {aviso && <p className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">{aviso}</p>}
            <p className="text-sm text-slate-500">
              Abra cada local que terá missa e adicione os horários. Locais sem horário não aparecem no site.
            </p>

            {locais.map((l) => (
              <div key={l.k} className="vidro overflow-hidden rounded-2xl">
                <button
                  type="button"
                  className="flex w-full items-center gap-3 p-4 text-left sm:p-5"
                  onClick={() => atualizarLocal(l.k, (x) => ({ ...x, aberto: !x.aberto }))}
                >
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${l.tipo === 'paroquia' ? 'bg-azul-50 text-azul-700' : 'bg-vinho-50 text-vinho-600 text-slate-600'}`}
                  >
                    {l.tipo === 'paroquia' ? 'Matriz' : l.local_id ? 'Capela' : 'Novo local'}
                  </span>
                  <span className="flex-1 font-semibold">{l.nome}</span>
                  {l.missas.length > 0 && (
                    <span className="text-xs text-azul-700">
                      {l.missas.length} {l.missas.length === 1 ? 'horário' : 'horários'}
                    </span>
                  )}
                  <ChevronDown className={`h-5 w-5 text-slate-500 transition ${l.aberto ? 'rotate-180' : ''}`} />
                </button>

                {l.aberto && (
                  <div className="space-y-5 border-t border-slate-200 p-4 sm:p-5">
                    <label className="block">
                      <span className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-500">
                        <MapPin className="h-3.5 w-3.5" /> Endereço (opcional)
                      </span>
                      <input
                        className="campo"
                        placeholder="Rua, número – bairro"
                        value={l.endereco}
                        maxLength={300}
                        onChange={(e) => atualizarLocal(l.k, (x) => ({ ...x, endereco: e.target.value }))}
                      />
                      {!l.endereco.trim() && (
                        <span className="mt-1 block text-xs text-azul-700">
                          Sem endereço, este local aparece só na lista de horários, sem o ponto no mapa.
                        </span>
                      )}
                    </label>

                    {eventosVisiveis.map((ev) => (
                      <div key={ev} className={`rounded-xl border p-4 ${ev === 'natal' ? 'border-vinho-200 bg-vinho-50' : 'border-sky-200 bg-sky-50'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-serif text-lg">{NOME_EVENTO[ev]}</h3>
                          {ev === 'ano_novo' && eventosVisiveis.includes('natal') && l.missas.some((m) => m.evento === 'natal' && m.hora) && (
                            <button type="button" className="text-xs text-sky-700 hover:underline" onClick={() => copiarNatalParaAnoNovo(l.k)}>
                              <Copy className="mr-1 inline h-3.5 w-3.5" />
                              Usar os mesmos horários do Natal
                            </button>
                          )}
                        </div>
                        <div className="mt-3 grid gap-4 md:grid-cols-2">
                          {BLOCOS.filter((b) => b.evento === ev).map(({ dia }) => {
                            const ms = l.missas.filter((m) => m.evento === ev && m.dia === dia);
                            return (
                              <div key={dia}>
                                <p className="text-sm font-medium">
                                  {NOME_DIA[ev][dia]} <span className="text-slate-500">· {dataCurta(ev, dia)}</span>
                                </p>
                                <div className="mt-2 space-y-3">
                                  {ms.map((m) => (
                                    <div key={m.k} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="time"
                                          required
                                          className="campo w-32"
                                          value={m.hora}
                                          onChange={(e) => atualizarMissa(l.k, m.k, { hora: e.target.value })}
                                          aria-label="Horário"
                                        />
                                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                                          <input
                                            type="checkbox"
                                            className="h-4 w-4 accent-[#1151d3]"
                                            checked={m.transmitida}
                                            onChange={(e) => atualizarMissa(l.k, m.k, { transmitida: e.target.checked })}
                                          />
                                          <Radio className="h-4 w-4 text-pink-600" /> Transmitida
                                        </label>
                                        <button
                                          type="button"
                                          className="ml-auto rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                                          onClick={() => atualizarLocal(l.k, (x) => ({ ...x, missas: x.missas.filter((y) => y.k !== m.k) }))}
                                          aria-label="Remover horário"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      </div>
                                      {m.transmitida && (
                                        <input
                                          className="campo mt-2"
                                          type="url"
                                          placeholder="Link da transmissão (YouTube, Facebook, Instagram…)"
                                          value={m.link_transmissao}
                                          maxLength={500}
                                          onChange={(e) => atualizarMissa(l.k, m.k, { link_transmissao: e.target.value })}
                                        />
                                      )}
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {(Object.keys(MARCADORES) as Marcador[])
                                          .filter((mk) => mk !== 'missa_galo' || (ev === 'natal' && dia === 'vespera'))
                                          .map((mk) => {
                                            const on = m.marcadores.includes(mk);
                                            return (
                                              <button
                                                key={mk}
                                                type="button"
                                                aria-pressed={on}
                                                className={`chip px-2.5 py-1 text-xs ${on ? 'chip-on' : 'chip-off'}`}
                                                onClick={() =>
                                                  atualizarMissa(l.k, m.k, {
                                                    marcadores: on ? m.marcadores.filter((x) => x !== mk) : [...m.marcadores, mk],
                                                  })
                                                }
                                              >
                                                {on && <Check className="h-3 w-3" />}
                                                {MARCADORES[mk]}
                                              </button>
                                            );
                                          })}
                                      </div>
                                      <input
                                        className="campo mt-2"
                                        placeholder="Observação (ex.: cantata, procissão, bênção das famílias…)"
                                        value={m.observacao}
                                        maxLength={500}
                                        onChange={(e) => atualizarMissa(l.k, m.k, { observacao: e.target.value })}
                                      />
                                    </div>
                                  ))}
                                  <button
                                    type="button"
                                    className="btn btn-sec w-full border-dashed"
                                    onClick={() => atualizarLocal(l.k, (x) => ({ ...x, missas: [...x.missas, missaVazia(ev, dia)] }))}
                                  >
                                    <Plus className="h-4 w-4" /> Adicionar horário
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {(l.local_id === null || capelasSemVinculo.some((c) => c.id === l.local_id)) && (
                      <button
                        type="button"
                        className="text-sm text-red-600 hover:underline"
                        onClick={() => setLocais((ls) => ls.filter((x) => x.k !== l.k))}
                      >
                        Remover este local
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {/* capelas que ainda não têm paróquia definida */}
            {capelasDisponiveis.length > 0 && (
              <div className="vidro rounded-2xl border-vinho-200 p-4 sm:p-5">
                <p className="text-sm font-semibold text-vinho-600">Capelas ainda sem paróquia definida</p>
                <p className="mt-1 text-xs text-slate-500">
                  Se alguma destas capelas pertence à sua paróquia, clique em “É da nossa paróquia” e informe os horários dela. O vínculo é
                  confirmado pela Arquidiocese na aprovação.
                </p>
                <ul className="mt-3 divide-y divide-slate-100">
                  {capelasDisponiveis.map((c) => {
                    const mesmaCidade = c.cidade === paroquia.cidade;
                    return (
                      <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {c.nome}
                            {mesmaCidade && (
                              <span className="ml-2 rounded-full bg-azul-50 px-2 py-0.5 text-xs font-semibold text-azul-700">mesma cidade</span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">
                            {c.cidade}
                            {c.endereco && ` · ${c.endereco}`}
                          </p>
                        </div>
                        <button type="button" className="btn btn-sec px-3 py-1.5" onClick={() => adicionarCapela(c)}>
                          <Plus className="h-4 w-4" /> É da nossa paróquia
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* local que não está em lista nenhuma */}
            <div className="vidro rounded-2xl p-4 sm:p-5">
              <p className="text-sm font-medium">Falta algum outro local de celebração?</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  className="campo sm:flex-1"
                  placeholder="Nome do local (ex.: Capela Santa Luzia, Salão comunitário)"
                  value={novoNome}
                  maxLength={200}
                  onChange={(e) => setNovoNome(e.target.value)}
                />
                <button type="button" className="btn btn-sec" onClick={adicionarLocal} disabled={novoNome.trim().length < 3}>
                  <Plus className="h-4 w-4" /> Adicionar
                </button>
              </div>
            </div>
          </section>

          {/* 3. Responsável */}
          <section className="vidro space-y-4 rounded-2xl p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-serif text-xl">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-azul-500 text-sm font-bold text-white">3</span>
              {admin ? 'Salvar' : 'Quem está enviando'}
            </h2>
            <div className={`grid gap-4 sm:grid-cols-2 ${admin ? 'hidden' : ''}`}>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-500">Nome do responsável *</span>
                <input className="campo" required={!admin} minLength={3} maxLength={120} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-500">Telefone/WhatsApp ou e-mail *</span>
                <input className="campo" required={!admin} minLength={8} maxLength={120} value={contato} onChange={(e) => setContato(e.target.value)} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Observações gerais (não aparecem no site)</span>
              <textarea className="campo min-h-24" maxLength={1500} value={obsGeral} onChange={(e) => setObsGeral(e.target.value)} />
            </label>
            {/* campo invisível: pessoas não veem, robôs preenchem */}
            <input type="text" name="site" tabIndex={-1} autoComplete="off" className="hidden" value={site} onChange={(e) => setSite(e.target.value)} aria-hidden="true" />

            {erro && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
            <button type="submit" className="btn btn-ouro w-full py-3 text-base" disabled={enviando}>
              {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}{' '}
              {admin ? 'Salvar e publicar' : 'Enviar horários'}
            </button>
          </section>
        </>
      )}
    </form>
  );
}
