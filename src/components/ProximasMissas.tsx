'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock, MapPin } from 'lucide-react';
import { inicioMissa } from '@/lib/agenda';
import type { Evento } from '@/lib/config';
import type { HorarioPublico } from '@/lib/tipos';
import { formatarHora } from '@/lib/util';

type Grupo = { local: HorarioPublico['local']; horarios: HorarioPublico[]; distancia: number | null };

const JANELA_H = 4; // mostra o que começa nas próximas 4 horas
const TOLERANCIA_MIN = 15; // e o que começou há até 15 minutos

/**
 * Nos dias das celebrações (24, 25, 31 e 1º), destaca as missas que vão começar em breve,
 * respeitando os filtros escolhidos. Fora desses dias não aparece.
 */
export default function ProximasMissas({ grupos, onVer }: { grupos: Grupo[]; evento: Evento; onVer: (localId: number) => void }) {
  const [agora, setAgora] = useState<number | null>(null);
  useEffect(() => {
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const lista = useMemo(() => {
    if (agora === null) return [];
    const ini = agora - TOLERANCIA_MIN * 60_000;
    const fim = agora + JANELA_H * 3_600_000;
    const itens: { h: HorarioPublico; g: Grupo; t: number }[] = [];
    for (const g of grupos) {
      for (const h of g.horarios) {
        const t = inicioMissa(h.evento, h.dia, h.hora).getTime();
        if (t >= ini && t <= fim) itens.push({ h, g, t });
      }
    }
    itens.sort((a, b) => a.t - b.t || (a.g.distancia ?? 1e9) - (b.g.distancia ?? 1e9));
    return itens.slice(0, 12);
  }, [grupos, agora]);

  if (!lista.length || agora === null) return null;

  const quando = (t: number) => {
    const min = Math.round((t - agora) / 60_000);
    if (min <= 0) return 'começando agora';
    if (min < 60) return `em ${min} min`;
    const h = Math.floor(min / 60);
    const r = min % 60;
    return `em ${h}h${r ? String(r).padStart(2, '0') : ''}`;
  };

  return (
    <section className="mt-6 rounded-2xl border-2 border-dourado-400 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="flex items-center gap-2 font-serif text-lg text-azul-900">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-vinho-500 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-vinho-500" />
        </span>
        Próximas missas
      </h2>
      <p className="text-xs text-slate-500">Celebrações que começam nas próximas {JANELA_H} horas{lista.some((x) => x.g.distancia !== null) ? ', das mais perto para as mais longe' : ''}.</p>
      <ul className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {lista.map(({ h, g, t }) => (
          <li key={h.id} className="w-64 shrink-0 sm:w-auto">
            <button
              type="button"
              onClick={() => onVer(g.local.id)}
              className="h-full w-full rounded-xl border border-slate-200 p-3 text-left hover:border-azul-500"
            >
              <p className="flex items-center gap-1.5 text-lg font-bold text-azul-700">
                <Clock className="h-4 w-4" /> {formatarHora(h.hora)}
                <span className="ml-auto text-xs font-medium text-vinho-600">{quando(t)}</span>
              </p>
              <p className="mt-1 font-semibold leading-snug text-azul-900">{g.local.nome}</p>
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="h-3 w-3" />
                {g.local.cidade}
                {g.distancia !== null && ` · ${g.distancia < 1 ? `${Math.round(g.distancia * 1000)} m` : `${g.distancia.toFixed(1)} km`}`}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
