'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export default function BotaoCopiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sec"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 2500);
        } catch {
          window.prompt('Copie o texto:', texto);
        }
      }}
    >
      {ok ? <Check className="h-4 w-4 text-pinho-600" /> : <Copy className="h-4 w-4" />} {ok ? 'Copiado!' : rotulo}
    </button>
  );
}
