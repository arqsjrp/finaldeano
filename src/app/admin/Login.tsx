'use client';

import { useActionState } from 'react';
import Image from 'next/image';
import { entrar } from './actions';

export default function Login() {
  const [estado, acao, pendente] = useActionState(entrar, undefined);
  return (
    <main className="faixa grid min-h-dvh place-items-center px-4">
      <form action={acao} className="vidro w-full max-w-sm p-6">
        <Image src="/img/brasao-270.png" alt="Brasão da Arquidiocese" width={88} height={88} className="mx-auto" priority />
        <h1 className="mt-4 text-center font-serif text-xl">Área administrativa</h1>
        <p className="text-center text-xs text-slate-500">Horários de Natal e Ano Novo</p>
        <input className="campo mt-6" type="password" name="senha" placeholder="Senha" required autoFocus autoComplete="current-password" />
        {estado?.erro && <p className="mt-3 text-sm text-red-600">{estado.erro}</p>}
        <button className="btn btn-ouro mt-4 w-full" disabled={pendente}>
          {pendente ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
