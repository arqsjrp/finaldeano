'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Bell, X } from 'lucide-react';

const INTERVALO_MS = 30_000;

/** Toca um "plim" curto (sem arquivo de áudio). */
function plim() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.4);
    });
  } catch {
    // navegador sem áudio: só o aviso visual
  }
}

/**
 * Confere a cada 30 s se chegaram respostas novas. Quando chega, mostra um aviso fixo,
 * coloca o número no título da aba e toca um som.
 */
export default function AlertaPendentes({ inicial }: { inicial: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const base = useRef(inicial); // quantidade que já estava na tela
  const ultimoAviso = useRef(0); // quantos "novos" já foram avisados com som
  const [novos, setNovos] = useState(0);
  const [total, setTotal] = useState(inicial);

  useEffect(() => {
    base.current = inicial;
    ultimoAviso.current = 0;
    setTotal(inicial);
    setNovos(0);
  }, [inicial]);

  useEffect(() => {
    const titulo = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = total > 0 ? `(${total}) ${titulo}` : titulo;
  }, [total]);

  useEffect(() => {
    let parado = false;
    async function conferir() {
      try {
        const r = await fetch('/api/admin/pendentes', { cache: 'no-store' });
        if (!r.ok) return;
        const { pendentes } = (await r.json()) as { pendentes: number };
        if (parado) return;
        setTotal(pendentes);
        const n = pendentes - base.current;
        if (n > ultimoAviso.current) plim();
        ultimoAviso.current = Math.max(n, 0);
        setNovos(Math.max(n, 0));
      } catch {
        // sem internet: tenta de novo depois
      }
    }
    const t = setInterval(conferir, INTERVALO_MS);
    return () => {
      parado = true;
      clearInterval(t);
    };
  }, []);

  if (novos <= 0) return null;

  const naAbaPendentes = pathname === '/admin' && (params.get('aba') ?? 'pendentes') === 'pendentes';
  return (
    <div className="fixed inset-x-0 top-0 z-[900] flex justify-center p-3">
      <div className="flex items-center gap-3 rounded-2xl bg-vinho-500 px-4 py-3 text-white shadow-2xl">
        <Bell className="h-5 w-5 animate-bounce" />
        <p className="text-sm font-semibold">
          {novos === 1 ? 'Chegou 1 resposta nova' : `Chegaram ${novos} respostas novas`} · {total} aguardando aprovação
        </p>
        <button
          type="button"
          className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-vinho-600 hover:bg-vinho-50"
          onClick={() => {
            base.current = total;
            ultimoAviso.current = 0;
            setNovos(0);
            if (naAbaPendentes) router.refresh();
            else router.push('/admin?aba=pendentes');
          }}
        >
          Ver agora
        </button>
        <button
          type="button"
          className="rounded-lg p-1 hover:bg-white/10"
          aria-label="Fechar aviso"
          onClick={() => {
            base.current = total;
            ultimoAviso.current = 0;
            setNovos(0);
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
