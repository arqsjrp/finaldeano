'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

/** Recarrega os dados da página (sem perder o que está aberto na tela). */
export default function BotaoAtualizar() {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  return (
    <button type="button" className="btn btn-sec" onClick={() => iniciar(() => router.refresh())} disabled={pendente}>
      <RefreshCw className={`h-4 w-4 ${pendente ? 'animate-spin' : ''}`} /> {pendente ? 'Atualizando…' : 'Atualizar'}
    </button>
  );
}
