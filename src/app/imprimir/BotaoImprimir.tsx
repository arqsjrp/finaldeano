'use client';

import { Printer } from 'lucide-react';

export default function BotaoImprimir() {
  return (
    <button type="button" className="btn btn-ouro" onClick={() => window.print()}>
      <Printer className="h-4 w-4" /> Imprimir ou salvar em PDF
    </button>
  );
}
