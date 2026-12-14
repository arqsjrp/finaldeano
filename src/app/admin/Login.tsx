'use client';

import { useActionState } from 'react';
import { Lock } from 'lucide-react';
import { entrar } from './actions';

export default function Login() {
  const [estado, acao, pendente] = useActionState(entrar, undefined);
  return (
    <main className="ceu grid min-h-dvh place-items-center px-4">
      <form action={acao} className="vidro w-full max-w-sm rounded-2xl p-6">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-ouro-500/15">
          <Lock className="h-6 w-6 text-ouro-400" />
        </div>
        <h1 className="mt-4 text-center font-serif text-2xl">Área administrativa</h1>
        <input className="campo mt-6" type="password" name="senha" placeholder="Senha" required autoFocus autoComplete="current-password" />
        {estado?.erro && <p className="mt-3 text-sm text-red-300">{estado.erro}</p>}
        <button className="btn btn-ouro mt-4 w-full" disabled={pendente}>
          {pendente ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
