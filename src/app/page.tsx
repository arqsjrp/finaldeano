import { eAdmin } from '@/lib/admin-auth';
import { ANO_NATAL, DATAS, NOME_ARQUIDIOCESE, eventoAtual, type Evento } from '@/lib/config';
import { horariosPublicos } from '@/lib/dados';
import Explorador from '@/components/Explorador';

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
    <main>
      <section className={`relative overflow-hidden ${natal ? 'ceu' : 'ceu-ano-novo'}`}>
        <div className="estrelas" />
        <div className="relative mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-6 sm:pt-16">
          {previa && (
            <div className="mb-4 inline-block rounded-full bg-vinho-500 px-3 py-1 text-xs font-semibold">
              Pré-visualização do administrador
            </div>
          )}
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-ouro-400">{NOME_ARQUIDIOCESE}</p>
          <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight sm:text-6xl">
            {natal ? (
              <>
                Missas de <span className="text-ouro-400">Natal</span> {ANO_NATAL}
              </>
            ) : (
              <>
                Missas de <span className="bg-gradient-to-r from-sky-300 via-ouro-300 to-pink-300 bg-clip-text text-transparent">Ano Novo</span>{' '}
                {ANO_NATAL + 1}
              </>
            )}
          </h1>
          <p className="mt-4 max-w-2xl text-base text-slate-300 sm:text-lg">
            {natal
              ? 'Encontre a celebração mais perto de você na véspera (24/12) e no dia de Natal (25/12).'
              : 'Encontre a celebração mais perto de você na véspera (31/12) e no dia 1º de janeiro.'}
          </p>
          {faltam > 0 && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-ouro-500/30 bg-ouro-500/10 px-4 py-1.5 text-sm text-ouro-300">
              {natal ? '★' : '✦'} Faltam {faltam} {faltam === 1 ? 'dia' : 'dias'} para a {natal ? 'véspera de Natal' : 'virada do ano'}
            </p>
          )}
        </div>
      </section>

      <Explorador horarios={horarios} evento={evento} />

      <footer className="border-t border-white/10 py-8 text-center text-xs text-slate-500">
        Horários informados pelas paróquias. Em caso de dúvida, confirme com a secretaria paroquial.
        <br />
        Mapa © colaboradores do OpenStreetMap.
      </footer>
    </main>
  );
}
