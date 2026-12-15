import Image from 'next/image';
import { eAdmin } from '@/lib/admin-auth';
import { ANO_NATAL, DATAS, eventoAtual, type Evento } from '@/lib/config';
import { horariosPublicos } from '@/lib/dados';
import Cabecalho from '@/components/Cabecalho';
import Explorador from '@/components/Explorador';
import Rodape from '@/components/Rodape';

export const dynamic = 'force-dynamic';

function diasAte(dataIso: string): number {
  const alvo = new Date(`${dataIso}T00:00:00-03:00`).getTime();
  return Math.ceil((alvo - Date.now()) / 86_400_000);
}

export default async function PaginaPublica({ searchParams }: { searchParams: Promise<{ visao?: string }> }) {
  // O administrador logado pode pré-visualizar a outra página com ?visao=natal ou ?visao=ano_novo
  const { visao } = await searchParams;
  let evento: Evento = eventoAtual();
  let previa = false;
  if ((visao === 'natal' || visao === 'ano_novo') && visao !== evento && (await eAdmin())) {
    evento = visao;
    previa = true;
  }

  const horarios = await horariosPublicos(evento);
  const natal = evento === 'natal';
  const faltam = diasAte(DATAS[evento].vespera);

  return (
    <>
      <Cabecalho atual="horarios" />
      <main>
        <section className={`relative overflow-hidden text-white ${natal ? 'faixa' : 'faixa-ano-novo'}`}>
          <div className="estrelas" />
          <div className="relative mx-auto flex max-w-7xl items-center gap-8 px-4 pb-14 pt-10 sm:px-6 sm:pt-12">
            <div className="flex-1">
              {previa && (
                <div className="mb-4 inline-block rounded-full bg-vinho-500 px-3 py-1 text-xs font-semibold">
                  Pré-visualização do administrador
                </div>
              )}
              <p className="text-xs font-medium uppercase tracking-[0.25em] text-dourado-300 sm:text-sm">
                {natal ? 'Celebrações do Natal do Senhor' : 'Celebrações de Ano Novo'}
              </p>
              <h1 className="mt-3 font-serif text-3xl font-semibold leading-tight sm:text-5xl">
                {natal ? (
                  <>
                    Missas de <span className="text-dourado-300">Natal</span> {ANO_NATAL}
                  </>
                ) : (
                  <>
                    Missas de <span className="text-dourado-300">Ano Novo</span> {ANO_NATAL + 1}
                  </>
                )}
              </h1>
              <p className="mt-4 max-w-2xl text-base text-white/85 sm:text-lg">
                {natal
                  ? 'Encontre a celebração mais perto de você na véspera (24/12) e no dia de Natal (25/12), nas paróquias e capelas da Arquidiocese.'
                  : 'Encontre a celebração mais perto de você na véspera (31/12) e no dia 1º de janeiro, nas paróquias e capelas da Arquidiocese.'}
              </p>
              {faltam > 0 && (
                <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-dourado-300/40 bg-white/10 px-4 py-1.5 text-sm text-dourado-300">
                  {natal ? '★' : '✦'} Faltam {faltam} {faltam === 1 ? 'dia' : 'dias'} para a {natal ? 'véspera de Natal' : 'virada do ano'}
                </p>
              )}
            </div>
            <Image
              src="/img/brasao-270.png"
              alt="Brasão da Arquidiocese de São José do Rio Preto"
              width={170}
              height={170}
              className="hidden shrink-0 drop-shadow-[0_8px_24px_rgba(0,0,0,0.35)] md:block"
            />
          </div>
        </section>

        <Explorador horarios={horarios} evento={evento} />
      </main>
      <Rodape />
    </>
  );
}
