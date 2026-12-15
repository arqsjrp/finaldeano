'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { CalendarPlus, Church, Clock, List, LocateFixed, MapPin, Navigation, Radio, Search, Share2, SlidersHorizontal, X } from 'lucide-react';
import { baixarIcs, linkGoogleAgenda } from '@/lib/agenda';
import { MARCADORES, type Marcador } from '@/lib/tipos';
import ProximasMissas from './ProximasMissas';
import { NOME_DIA, dataCurta, type Dia, type Evento } from '@/lib/config';
import type { HorarioPublico } from '@/lib/tipos';
import { distanciaKm, formatarHora, linkComoChegar, linkSeguro, normalizar } from '@/lib/util';
import type { PontoMapa } from './Mapa';

const Mapa = dynamic(() => import('./Mapa'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-sm text-slate-500">Carregando mapa…</div>,
});

type Periodo = 'todos' | 'manha' | 'tarde' | 'noite';
type Ordem = 'horario' | 'nome' | 'distancia';

export type Grupo = {
  local: HorarioPublico['local'];
  paroquia: HorarioPublico['paroquia'];
  horarios: HorarioPublico[];
  distancia: number | null;
};

const PERIODOS: { v: Periodo; rotulo: string }[] = [
  { v: 'todos', rotulo: 'Qualquer horário' },
  { v: 'manha', rotulo: 'Manhã' },
  { v: 'tarde', rotulo: 'Tarde' },
  { v: 'noite', rotulo: 'Noite' },
];

function noPeriodo(hora: string, p: Periodo) {
  const h = Number(hora.slice(0, 2));
  if (p === 'manha') return h < 12;
  if (p === 'tarde') return h >= 12 && h < 18;
  if (p === 'noite') return h >= 18;
  return true;
}

export default function Explorador({ horarios, evento }: { horarios: HorarioPublico[]; evento: Evento }) {
  const [q, setQ] = useState('');
  const [forania, setForania] = useState('');
  const [cidade, setCidade] = useState('');
  const [dia, setDia] = useState<Dia | 'todos'>('todos');
  const [periodo, setPeriodo] = useState<Periodo>('todos');
  const [soTransmitidas, setSoTransmitidas] = useState(false);
  const [posicao, setPosicao] = useState<{ lat: number; lng: number } | null>(null);
  const [ordem, setOrdem] = useState<Ordem>('horario');
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [aba, setAba] = useState<'lista' | 'mapa'>('lista');
  const [localizando, setLocalizando] = useState(false);
  const [agrupar, setAgrupar] = useState<'nenhum' | 'forania' | 'cidade'>('nenhum');
  const [filtrosAbertos, setFiltrosAbertos] = useState(false); // celular
  const [marcFiltro, setMarcFiltro] = useState<Marcador[]>([]);
  // quantos campos do quadro "Filtros" estão diferentes do padrão (aparece no botão no celular)
  const qtdFiltros = [forania, cidade, periodo !== 'todos', ordem !== 'horario', agrupar !== 'nenhum'].filter(Boolean).length;

  const foranias = useMemo(
    () => [...new Set(horarios.map((h) => h.local.forania).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [horarios],
  );
  const cidades = useMemo(
    () => [...new Set(horarios.map((h) => h.local.cidade).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [horarios],
  );

  const grupos = useMemo(() => {
    const termo = normalizar(q.trim());
    const filtrados = horarios.filter((h) => {
      if (forania && h.local.forania !== forania) return false;
      if (cidade && h.local.cidade !== cidade) return false;
      if (dia !== 'todos' && h.dia !== dia) return false;
      if (!noPeriodo(h.hora, periodo)) return false;
      if (soTransmitidas && !h.transmitida) return false;
      if (marcFiltro.length && !marcFiltro.every((mk) => h.marcadores.includes(mk))) return false;
      if (termo) {
        const alvo = normalizar(`${h.local.nome} ${h.paroquia.nome} ${h.local.endereco} ${h.local.cidade} ${h.local.forania ?? ''} ${h.observacao}`);
        if (!termo.split(/\s+/).every((t) => alvo.includes(t))) return false;
      }
      return true;
    });
    const mapa = new Map<number, Grupo>();
    for (const h of filtrados) {
      let g = mapa.get(h.local.id);
      if (!g) {
        const d = posicao && h.local.lat && h.local.lng ? distanciaKm(posicao, { lat: h.local.lat, lng: h.local.lng }) : null;
        g = { local: h.local, paroquia: h.paroquia, horarios: [], distancia: d };
        mapa.set(h.local.id, g);
      }
      g.horarios.push(h);
    }
    const lista = [...mapa.values()];
    const chaveHora = (g: Grupo) => {
      const ord = (h: HorarioPublico) => (h.dia === 'vespera' ? '0' : '1') + h.hora;
      return g.horarios.map(ord).sort()[0];
    };
    lista.sort((a, b) => {
      if (ordem === 'distancia') return (a.distancia ?? 1e9) - (b.distancia ?? 1e9);
      if (ordem === 'nome') return a.local.nome.localeCompare(b.local.nome, 'pt-BR');
      return chaveHora(a).localeCompare(chaveHora(b)) || a.local.nome.localeCompare(b.local.nome, 'pt-BR');
    });
    return lista;
  }, [horarios, q, forania, cidade, dia, periodo, soTransmitidas, marcFiltro, posicao, ordem]);

  // marcadores que existem nos horários publicados (só mostra o filtro de quem existe)
  const marcadoresUsados = useMemo(
    () => (Object.keys(MARCADORES) as Marcador[]).filter((mk) => horarios.some((h) => h.marcadores.includes(mk))),
    [horarios],
  );

  const pontos: PontoMapa[] = useMemo(
    () =>
      grupos
        .filter((g) => g.local.lat && g.local.lng)
        .map((g) => ({
          id: g.local.id,
          lat: g.local.lat!,
          lng: g.local.lng!,
          nome: g.local.nome,
          tipo: g.local.tipo,
          subtitulo: g.local.tipo === 'capela' ? g.paroquia.nome : g.local.cidade,
          horarios: g.horarios.map((h) => ({ rotulo: `${dataCurta(evento, h.dia)} · ${formatarHora(h.hora)}`, transmitida: h.transmitida })),
          comoChegar: linkComoChegar(g.local),
        })),
    [grupos, evento],
  );

  // seções da lista quando o usuário escolhe agrupar por forania ou cidade (a ordem dentro de cada seção é mantida)
  const secoes = useMemo(() => {
    if (agrupar === 'nenhum') return [{ titulo: '', itens: grupos }];
    const m = new Map<string, Grupo[]>();
    for (const g of grupos) {
      const k = agrupar === 'forania' ? (g.local.forania ?? 'Outras') : g.local.cidade;
      m.set(k, [...(m.get(k) ?? []), g]);
    }
    return [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
      .map(([k, itens]) => ({ titulo: agrupar === 'forania' && k !== 'Outras' ? `Forania ${k}` : k, itens }));
  }, [grupos, agrupar]);

  const totalCelebracoes = grupos.reduce((n, g) => n + g.horarios.length, 0);
  const filtrosAtivos = !!(q || forania || cidade || dia !== 'todos' || periodo !== 'todos' || soTransmitidas || marcFiltro.length);

  function limpar() {
    setMarcFiltro([]);
    setQ('');
    setForania('');
    setCidade('');
    setDia('todos');
    setPeriodo('todos');
    setSoTransmitidas(false);
  }

  function pertoDeMim() {
    if (!navigator.geolocation) return alert('Seu navegador não permite localização.');
    setLocalizando(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPosicao({ lat: p.coords.latitude, lng: p.coords.longitude });
        setOrdem('distancia');
        setLocalizando(false);
      },
      () => {
        setLocalizando(false);
        alert('Não foi possível obter sua localização. Verifique a permissão do navegador.');
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  useEffect(() => {
    const ver = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      setSelecionado(id);
      setAba('lista');
      setTimeout(() => document.getElementById(`local-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    };
    window.addEventListener('ver-lista', ver);
    return () => window.removeEventListener('ver-lista', ver);
  }, []);

  function verNoMapa(id: number) {
    setSelecionado(id);
    setAba('mapa');
  }

  if (!horarios.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <Church className="mx-auto h-10 w-10 text-azul-500" />
        <h2 className="mt-4 font-serif text-2xl text-azul-900">Os horários estão sendo cadastrados</h2>
        <p className="mt-2 text-slate-500">Volte em breve para conferir as celebrações das paróquias e capelas.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      {/* Filtros */}
      {/* no celular o quadro não fica fixo e as opções ficam recolhidas no botão "Filtros" */}
      <div className="vidro relative z-[500] -mt-6 rounded-2xl p-3 shadow-xl sm:p-4 lg:sticky lg:top-2">
        <div className="flex flex-col gap-3 lg:flex-row">
          <div className="flex flex-1 gap-2">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                className="campo pl-9"
                placeholder="Buscar paróquia, capela, bairro…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar"
              />
            </label>
            <button
              type="button"
              className={`btn shrink-0 lg:hidden ${filtrosAbertos || qtdFiltros ? 'btn-ouro' : 'btn-sec'}`}
              onClick={() => setFiltrosAbertos(!filtrosAbertos)}
              aria-expanded={filtrosAbertos}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
            </button>
          </div>
          <div className={`${filtrosAbertos ? 'grid' : 'hidden'} grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:gap-3`}>
            <select className="campo lg:w-52" value={forania} onChange={(e) => setForania(e.target.value)} aria-label="Forania">
              <option value="">Todas as foranias</option>
              {foranias.map((f) => (
                <option key={f} value={f}>
                  Forania {f}
                </option>
              ))}
            </select>
            <select className="campo lg:w-48" value={cidade} onChange={(e) => setCidade(e.target.value)} aria-label="Cidade">
              <option value="">Todas as cidades</option>
              {cidades.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select className="campo lg:w-40" value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} aria-label="Período">
              {PERIODOS.map((p) => (
                <option key={p.v} value={p.v}>
                  {p.rotulo}
                </option>
              ))}
            </select>
            <select className="campo lg:w-40" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} aria-label="Ordenar">
              <option value="horario">Por horário</option>
              <option value="nome">Por nome</option>
              <option value="distancia" disabled={!posicao}>
                Mais perto
              </option>
            </select>
            <select
              className="campo lg:w-44"
              value={agrupar}
              onChange={(e) => setAgrupar(e.target.value as typeof agrupar)}
              aria-label="Agrupar"
            >
              <option value="nenhum">Sem agrupar</option>
              <option value="forania">Agrupar por forania</option>
              <option value="cidade">Agrupar por cidade</option>
            </select>
          </div>
        </div>
        {/* no celular os botões ficam numa linha que rola para o lado */}
        <div className="-mx-3 mt-3 flex items-center gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {(['todos', 'vespera', 'dia'] as const).map((d) => (
            <button key={d} className={`chip ${dia === d ? 'chip-on' : 'chip-off'}`} onClick={() => setDia(d)}>
              {d === 'todos' ? (
                'Os dois dias'
              ) : (
                <>
                  <span className="hidden sm:inline">{NOME_DIA[evento][d]} · </span>
                  <span className="sm:hidden">{d === 'vespera' ? 'Véspera · ' : ''}</span>
                  {dataCurta(evento, d)}
                </>
              )}
            </button>
          ))}
          <button className={`chip ${soTransmitidas ? 'chip-on' : 'chip-off'}`} onClick={() => setSoTransmitidas(!soTransmitidas)}>
            <Radio className="h-4 w-4" /> Transmitidas
          </button>
          {marcadoresUsados.map((mk) => {
            const on = marcFiltro.includes(mk);
            return (
              <button
                key={mk}
                className={`chip ${on ? 'chip-on' : 'chip-off'}`}
                onClick={() => setMarcFiltro(on ? marcFiltro.filter((x) => x !== mk) : [...marcFiltro, mk])}
              >
                {MARCADORES[mk]}
              </button>
            );
          })}
          <button className={`chip ${posicao ? 'chip-on' : 'chip-off'}`} onClick={pertoDeMim} disabled={localizando}>
            <LocateFixed className="h-4 w-4" /> {localizando ? 'Localizando…' : 'Perto de mim'}
          </button>
          {filtrosAtivos && (
            <button className="chip chip-off" onClick={limpar}>
              <X className="h-4 w-4" /> Limpar
            </button>
          )}
          <span className="ml-auto hidden text-sm text-slate-500 sm:inline">
            {grupos.length} {grupos.length === 1 ? 'local' : 'locais'} · {totalCelebracoes}{' '}
            {totalCelebracoes === 1 ? 'celebração' : 'celebrações'}
          </span>
        </div>
      </div>

      <ProximasMissas
        grupos={grupos}
        evento={evento}
        onVer={(id) => {
          setSelecionado(id);
          setAba('lista');
          setTimeout(() => document.getElementById(`local-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
        }}
      />

      <p className="mt-3 text-center text-xs text-slate-500 sm:hidden">
        {grupos.length} {grupos.length === 1 ? 'local' : 'locais'} · {totalCelebracoes} {totalCelebracoes === 1 ? 'celebração' : 'celebrações'}
      </p>

      {/* Conteúdo: lista + mapa */}
      <div className="mt-3 grid gap-6 sm:mt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className={`${aba === 'lista' ? 'block' : 'hidden'} space-y-4 lg:block`}>
          {grupos.length === 0 && (
            <div className="vidro rounded-2xl p-8 text-center text-slate-500">
              Nenhuma celebração encontrada com esses filtros.
              <button className="btn btn-sec mt-4" onClick={limpar}>
                Limpar filtros
              </button>
            </div>
          )}
          {secoes.map((s) => (
            <div key={s.titulo || 'todos'} className="space-y-4">
              {s.titulo && (
                <h2 className="flex items-baseline justify-between border-b-2 border-azul-500 pb-1 pt-2 font-serif text-lg text-azul-900">
                  {s.titulo}
                  <span className="font-sans text-xs text-slate-500">
                    {s.itens.length} {s.itens.length === 1 ? 'local' : 'locais'}
                  </span>
                </h2>
              )}
              {s.itens.map((g) => (
                <Cartao
                  key={g.local.id}
                  grupo={g}
                  evento={evento}
                  ativo={selecionado === g.local.id}
                  onVerNoMapa={() => verNoMapa(g.local.id)}
                />
              ))}
            </div>
          ))}
        </div>
        <div className={`${aba === 'mapa' ? 'block' : 'hidden'} lg:block`}>
          <div className="vidro sticky top-40 h-[calc(100dvh-12rem)] overflow-hidden rounded-2xl lg:h-[calc(100dvh-11rem)]">
            <Mapa pontos={pontos} selecionado={selecionado} onSelecionar={setSelecionado} posicao={posicao} visivel={aba === 'mapa'} />
          </div>
        </div>
      </div>

      {/* Alternador lista/mapa no celular */}
      <div className="fixed inset-x-0 bottom-4 z-[600] flex justify-center lg:hidden">
        <div className="vidro flex rounded-full p-1 shadow-2xl">
          <button className={`chip border-0 ${aba === 'lista' ? 'chip-on' : 'text-slate-800'}`} onClick={() => setAba('lista')}>
            <List className="h-4 w-4" /> Lista
          </button>
          <button className={`chip border-0 ${aba === 'mapa' ? 'chip-on' : 'text-slate-800'}`} onClick={() => setAba('mapa')}>
            <MapPin className="h-4 w-4" /> Mapa
          </button>
        </div>
      </div>
    </div>
  );
}

/** Horário clicável: mostra os marcadores e abre as opções de "Adicionar à agenda". */
function ChipHorario({ h, local }: { h: HorarioPublico; local: HorarioPublico['local'] }) {
  const [aberto, setAberto] = useState(false);
  const dados = { evento: h.evento, dia: h.dia, hora: h.hora, local: local.nome, endereco: local.endereco, cidade: local.cidade, observacao: h.observacao };
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-expanded={aberto}
        title="Adicionar à agenda"
        className="inline-flex items-center gap-1.5 rounded-lg border border-azul-200 bg-azul-50 px-3 py-1.5 font-semibold text-azul-700 hover:border-azul-500"
      >
        <Clock className="h-3.5 w-3.5" />
        {formatarHora(h.hora)}
        {h.transmitida && <Radio className="h-3.5 w-3.5 text-pink-600" aria-label="transmitida" />}
        {h.marcadores.map((mk) => (
          <span key={mk} className="rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-vinho-600">
            {MARCADORES[mk]}
          </span>
        ))}
        <CalendarPlus className="h-3.5 w-3.5 opacity-60" />
      </button>
      {aberto && (
        <>
          <button type="button" className="fixed inset-0 z-[650] cursor-default" aria-label="Fechar" onClick={() => setAberto(false)} />
          <div className="absolute left-0 top-full z-[660] mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-xl">
            <p className="px-3 py-1.5 text-xs text-slate-500">Adicionar à agenda (lembrete 1 h antes)</p>
            <button
              type="button"
              className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50"
              onClick={() => {
                baixarIcs(dados);
                setAberto(false);
              }}
            >
              📱 Celular (iPhone/Android)
            </button>
            <a
              className="block rounded-lg px-3 py-2 hover:bg-slate-50"
              href={linkGoogleAgenda(dados)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setAberto(false)}
            >
              📅 Google Agenda
            </a>
          </div>
        </>
      )}
    </div>
  );
}

function Cartao({ grupo, evento, ativo, onVerNoMapa }: { grupo: Grupo; evento: Evento; ativo: boolean; onVerNoMapa: () => void }) {
  const { local, paroquia, horarios, distancia } = grupo;
  const porDia = (['vespera', 'dia'] as const).map((d) => ({ d, hs: horarios.filter((h) => h.dia === d) })).filter((x) => x.hs.length);
  const obs = horarios.filter((h) => h.observacao);
  const transmissoes = horarios.map((h) => linkSeguro(h.link_transmissao)).filter(Boolean) as string[];

  async function compartilhar() {
    const texto =
      `${local.nome} (${local.cidade})\n` +
      porDia.map(({ d, hs }) => `${NOME_DIA[evento][d]} ${dataCurta(evento, d)}: ${hs.map((h) => formatarHora(h.hora)).join(', ')}`).join('\n') +
      (local.endereco ? `\n${local.endereco}` : '');
    const url = window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({ title: local.nome, text: texto, url });
      } catch {}
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${url}`)}`, '_blank', 'noopener');
    }
  }

  return (
    <article
      id={`local-${local.id}`}
      className={`vidro rounded-2xl p-5 transition ${ativo ? 'border-azul-500 ring-2 ring-azul-100' : 'hover:border-slate-300'}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded-full px-2.5 py-0.5 font-semibold ${local.tipo === 'paroquia' ? 'bg-azul-50 text-azul-700' : 'bg-vinho-50 text-vinho-600'}`}
        >
          {local.tipo === 'paroquia' ? 'Paróquia' : 'Capela'}
        </span>
        <span className="text-slate-500">
          {local.cidade}
          {local.forania && ` · Forania ${local.forania}`}
        </span>
        {distancia !== null && <span className="ml-auto text-azul-700">{distancia < 1 ? `${Math.round(distancia * 1000)} m` : `${distancia.toFixed(1)} km`}</span>}
      </div>
      <h3 className="mt-2 text-lg font-bold leading-snug text-azul-900">{local.nome}</h3>
      {local.tipo === 'capela' && <p className="text-sm text-slate-500">{paroquia.nome}</p>}
      {local.endereco && (
        <p className="mt-2 flex gap-2 text-sm text-slate-600">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          {local.endereco}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {porDia.map(({ d, hs }) => (
          <div key={d}>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {NOME_DIA[evento][d]} · {dataCurta(evento, d)}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {hs.map((h) => (
                <ChipHorario key={h.id} h={h} local={local} />
              ))}
            </div>
          </div>
        ))}
      </div>

      {obs.length > 0 && (
        <ul className="mt-4 space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          {obs.map((h) => (
            <li key={h.id}>
              <span className="font-semibold text-slate-800">{formatarHora(h.hora)}:</span> {h.observacao}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn btn-ouro" href={linkComoChegar(local)} target="_blank" rel="noopener noreferrer">
          <Navigation className="h-4 w-4" /> Como chegar
        </a>
        {local.lat && (
          <button className="btn btn-sec" onClick={onVerNoMapa}>
            <MapPin className="h-4 w-4" /> Ver no mapa
          </button>
        )}
        {[...new Set(transmissoes)].map((url) => (
          <a key={url} className="btn btn-sec" href={url} target="_blank" rel="noopener noreferrer">
            <Radio className="h-4 w-4 text-pink-600" /> Assistir
          </a>
        ))}
        <button className="btn btn-sec" onClick={compartilhar} aria-label="Compartilhar">
          <Share2 className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}
