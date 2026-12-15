import type { Metadata } from 'next';
import { ANO_NATAL, eventoAtual } from '@/lib/config';
import { listarParoquias } from '@/lib/dados';
import Cabecalho from '@/components/Cabecalho';
import FormCadastro from '@/components/FormCadastro';
import Rodape from '@/components/Rodape';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Cadastro de horários – Natal e Ano Novo', robots: { index: false } };

export default async function PaginaCadastro() {
  const { paroquias, capelasSemVinculo } = await listarParoquias();
  return (
    <>
      <Cabecalho atual="cadastro" />
      <main className="min-h-dvh">
        <section className="faixa relative overflow-hidden text-white">
          <div className="estrelas" />
          <div className="relative mx-auto max-w-4xl px-4 pb-10 pt-8 sm:px-6">
            <p className="text-xs font-medium uppercase tracking-[0.25em] text-dourado-300 sm:text-sm">Cadastro das paróquias</p>
            <h1 className="mt-2 font-serif text-2xl font-semibold sm:text-4xl">
              {eventoAtual() === 'natal' ? `Horários de Natal ${ANO_NATAL} e Ano Novo ${ANO_NATAL + 1}` : `Horários de Ano Novo ${ANO_NATAL + 1}`}
            </h1>
            <p className="mt-3 text-white/85">
              Informe os horários das missas da paróquia e das capelas. Depois de conferidos pela Arquidiocese, eles aparecem no site de
              divulgação. Pode enviar quantas vezes precisar: o formulário abre com o que já foi informado e só o que você corrigir ou
              acrescentar é atualizado.
            </p>
          </div>
        </section>
        <div className="mx-auto max-w-4xl px-4 pb-12 sm:px-6">
          <FormCadastro paroquias={paroquias} capelasSemVinculo={capelasSemVinculo} />
        </div>
      </main>
      <Rodape />
    </>
  );
}
