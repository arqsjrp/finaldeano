export type Evento = 'natal' | 'ano_novo';
export type Dia = 'vespera' | 'dia';

export const ANO_NATAL = Number(process.env.NEXT_PUBLIC_ANO_NATAL || 2026);

export const DATAS: Record<Evento, Record<Dia, string>> = {
  natal: { vespera: `${ANO_NATAL}-12-24`, dia: `${ANO_NATAL}-12-25` },
  ano_novo: { vespera: `${ANO_NATAL}-12-31`, dia: `${ANO_NATAL + 1}-01-01` },
};

/** A partir deste instante a página pública passa a mostrar o Ano Novo (sem data para sair). */
export const VIRADA_ANO_NOVO = new Date(`${ANO_NATAL}-12-26T00:00:00-03:00`);

export function eventoAtual(agora: Date = new Date()): Evento {
  return agora >= VIRADA_ANO_NOVO ? 'ano_novo' : 'natal';
}

export const NOME_EVENTO: Record<Evento, string> = { natal: 'Natal', ano_novo: 'Ano Novo' };

export const NOME_DIA: Record<Evento, Record<Dia, string>> = {
  natal: { vespera: 'Véspera de Natal', dia: 'Dia de Natal' },
  ano_novo: { vespera: 'Véspera de Ano Novo', dia: 'Dia 1º do Ano' },
};

const fmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
/** "qui., 24/12" */
export function dataCurta(evento: Evento, dia: Dia): string {
  return fmt.format(new Date(`${DATAS[evento][dia]}T12:00:00Z`));
}

export const BLOCOS: { evento: Evento; dia: Dia }[] = [
  { evento: 'natal', dia: 'vespera' },
  { evento: 'natal', dia: 'dia' },
  { evento: 'ano_novo', dia: 'vespera' },
  { evento: 'ano_novo', dia: 'dia' },
];

export const TITULO_SITE = 'Missas de Natal e Ano Novo';
export const NOME_ARQUIDIOCESE = 'Arquidiocese de São José do Rio Preto';
