'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const INTERVALO_MS = 60_000;

/**
 * Confere a cada minuto (só com a aba visível) se os horários publicados mudaram.
 * Se mudaram, recarrega os dados mantendo filtros, busca e posição do mapa.
 */
export default function AtualizacaoAutomatica() {
  const router = useRouter();
  const ultima = useRef<string | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);

  useEffect(() => {
    let parado = false;
    async function conferir() {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/api/versao');
        if (!r.ok) return;
        const { versao } = (await r.json()) as { versao: string };
        if (parado) return;
        if (ultima.current && ultima.current !== versao) {
          router.refresh();
          setAtualizadoEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
        }
        ultima.current = versao;
      } catch {
        // sem internet: tenta de novo no próximo ciclo
      }
    }
    conferir();
    const t = setInterval(conferir, INTERVALO_MS);
    const aoVoltar = () => document.visibilityState === 'visible' && conferir();
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      parado = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [router]);

  if (!atualizadoEm) return null;
  return (
    <div className="fixed bottom-20 left-1/2 z-[700] -translate-x-1/2 rounded-full bg-azul-900 px-4 py-2 text-xs text-white shadow-lg lg:bottom-6">
      Horários atualizados às {atualizadoEm}
    </div>
  );
}
