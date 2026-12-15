import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { eAdmin } from '@/lib/admin-auth';
import { listarParoquias } from '@/lib/dados';
import FormCadastro from '@/components/FormCadastro';
import Login from '../Login';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Editar horários – Administração', robots: { index: false, follow: false } };

export default async function EditarAdmin({ searchParams }: { searchParams: Promise<{ paroquia?: string }> }) {
  if (!(await eAdmin())) return <Login />;
  const { paroquia } = await searchParams;
  const { paroquias, capelasSemVinculo } = await listarParoquias();
  const inicial = Number(paroquia) || undefined;

  return (
    <main className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link href="/admin" className="btn btn-sec">
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
          <div>
            <h1 className="font-serif text-xl">Editar horários</h1>
            <p className="text-xs text-slate-500">As alterações salvas aqui são publicadas na hora, sem passar pela aprovação.</p>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-4xl px-4 pb-12 sm:px-6">
        <FormCadastro paroquias={paroquias} capelasSemVinculo={capelasSemVinculo} admin paroquiaInicialId={inicial} />
      </div>
    </main>
  );
}
