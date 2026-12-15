import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { eAdmin } from '@/lib/admin-auth';
import { listarParoquias, listarTodasForanias } from '@/lib/dados';
import BotaoAtualizar from '@/components/BotaoAtualizar';
import Login from '../Login';
import GerenciarForanias from './GerenciarForanias';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Foranias – Administração', robots: { index: false, follow: false } };

export default async function PaginaForanias() {
  if (!(await eAdmin())) return <Login />;
  const [{ paroquias }, foranias] = await Promise.all([listarParoquias(), listarTodasForanias()]);
  return (
    <main className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link href="/admin" className="btn btn-sec">
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
          <div>
            <h1 className="font-serif text-xl">Foranias</h1>
            <p className="text-xs text-slate-500">Ao mudar uma paróquia de forania, as capelas dela acompanham.</p>
          </div>
          <div className="ml-auto">
            <BotaoAtualizar />
          </div>
        </div>
      </header>
      <GerenciarForanias
        foranias={foranias}
        paroquias={paroquias.map((p) => ({ id: p.id, nome: p.nome, cidade: p.cidade, forania: p.forania, capelas: p.capelas.length }))}
      />
    </main>
  );
}
