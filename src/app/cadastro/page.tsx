import type { Metadata } from 'next';
import { ANO_NATAL, NOME_ARQUIDIOCESE } from '@/lib/config';
import { listarParoquias } from '@/lib/dados';
import FormCadastro from '@/components/FormCadastro';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Cadastro de horários – Natal e Ano Novo', robots: { index: false } };

export default async function PaginaCadastro() {
  const { paroquias, capelasSemVinculo } = await listarParoquias();
  return (
    <main className="ceu min-h-dvh">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-ouro-400">{NOME_ARQUIDIOCESE}</p>
        <h1 className="mt-2 font-serif text-3xl font-semibold sm:text-4xl">
          Horários de Natal {ANO_NATAL} e Ano Novo {ANO_NATAL + 1}
        </h1>
        <p className="mt-3 text-slate-300">
          Informe os horários das missas da paróquia e das capelas. Depois de conferidos pela Arquidiocese, eles aparecem no site de
          divulgação. Pode enviar quantas vezes precisar: o formulário abre com o que já foi informado e só o que você corrigir
          ou acrescentar é atualizado.
        </p>
        <FormCadastro paroquias={paroquias} capelasSemVinculo={capelasSemVinculo} />
      </div>
    </main>
  );
}
