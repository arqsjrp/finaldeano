import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { eAdmin } from '@/lib/admin-auth';
import { listarParoquias } from '@/lib/dados';
import Login from '../Login';
import GerenciarLocais from './GerenciarLocais';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Paróquias e capelas – Administração', robots: { index: false, follow: false } };

export default async function PaginaLocais() {
  if (!(await eAdmin())) return <Login />;
  const { paroquias, capelasSemVinculo } = await listarParoquias();

  // só os campos necessários vão para o navegador
  const enxuto = <T extends { id: number; nome: string; cidade: string; forania: string | null; endereco: string }>(l: T) => ({
    id: l.id,
    nome: l.nome,
    cidade: l.cidade,
    forania: l.forania,
    endereco: l.endereco,
  });

  return (
    <main className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link href="/admin" className="btn btn-sec">
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
          <div>
            <h1 className="font-serif text-xl">Paróquias e capelas</h1>
            <p className="text-xs text-slate-500">Cada capela pertence a uma única paróquia. Uma paróquia pode ter várias capelas.</p>
          </div>
        </div>
      </header>
      <GerenciarLocais
        paroquias={paroquias.map((p) => ({ ...enxuto(p), capelas: p.capelas.map(enxuto) }))}
        semParoquia={capelasSemVinculo.map(enxuto)}
      />
    </main>
  );
}
