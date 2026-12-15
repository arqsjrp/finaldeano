import type { Dia, Evento } from './config';

export type Local = {
  id: number;
  tipo: 'paroquia' | 'capela';
  nome: string;
  cidade: string;
  forania: string | null;
  endereco: string;
  telefone: string;
  paroquia_id: number | null;
  lat: number | null;
  lng: number | null;
  geo_aprox: boolean;
};

export type Missa = {
  evento: Evento;
  dia: Dia;
  hora: string; // HH:MM
  transmitida: boolean;
  link_transmissao: string;
  observacao: string;
  marcadores: Marcador[];
};

export const MARCADORES = {
  missa_galo: 'Missa do Galo',
  libras: 'Com Libras',
  acessivel: 'Acessível (cadeirantes)',
  coral: 'Com coral/cantata',
} as const;
export type Marcador = keyof typeof MARCADORES;

export type LocalEnvio = {
  local_id: number | null; // null = local novo informado pela paróquia
  nome: string;
  endereco: string;
  missas: Missa[];
};

export type DadosEnvio = { locais: LocalEnvio[] };

export type Envio = {
  id: string;
  paroquia_id: number;
  responsavel: string;
  contato: string;
  observacao_geral: string;
  dados: DadosEnvio;
  alteracoes: import('./alteracoes').Alteracao[];
  origem_envio_id: string | null;
  status: 'pendente' | 'aprovado' | 'rejeitado' | 'substituido';
  motivo: string;
  criado_em: string;
  revisado_em: string | null;
};

/** Linha exibida na página pública */
export type HorarioPublico = {
  id: number;
  evento: Evento;
  dia: Dia;
  hora: string;
  transmitida: boolean;
  link_transmissao: string;
  observacao: string;
  marcadores: Marcador[];
  local: Pick<Local, 'id' | 'tipo' | 'nome' | 'cidade' | 'forania' | 'endereco' | 'telefone' | 'lat' | 'lng' | 'geo_aprox'>;
  paroquia: { id: number; nome: string };
};
