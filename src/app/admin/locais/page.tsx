import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { eAdmin } from '@/lib/admin-auth';
import { listarExcluidos, listarForanias, listarParoquias } from '@/lib/dados';
import type { Local } from '@/lib/tipos';
import BotaoAtualizar from '@/components/BotaoAtualizar';
import Login from '../Login';
import GerenciarLocais, { type LocalAdmin } from './GerenciarLocais';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Paróquias e capelas – Administração', robots: { index: false, follow: false } };

// só os campos necessários vão para o navegador
const enxuto = (l: Local): LocalAdmin => ({
  id: l.id,
  tipo: l.tipo,
  nome: l.nome,
  cidade: l.cidade,
  forania: l.forania,
  endereco: l.endereco,
  telefone: l.telefone,
  paroquia_id: l.paroquia_id,
  lat: l.lat,
  lng: l.lng,
  geo_aprox: l.geo_aprox,
});

export default async function PaginaLocais() {
  if (!(await eAdmin())) return <Login />;
  const [{ paroquias, capelasSemVinculo }, excluidos, foranias] = await Promise.all([listarParoquias(), listarExcluidos(), listarForanias()]);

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
          <div className="ml-auto">
            <BotaoAtualizar />
          </div>
        </div>
      </header>
      <GerenciarLocais
        paroquias={paroquias.map((p) => ({ ...enxuto(p), capelas: p.capelas.map(enxuto) }))}
        semParoquia={capelasSemVinculo.map(enxuto)}
        excluidos={excluidos.map(enxuto)}
        foranias={foranias}
      />
    </main>
  );
}
