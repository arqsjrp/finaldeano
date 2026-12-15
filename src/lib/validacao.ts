import { z } from 'zod';

const texto = (max: number) => z.string().trim().max(max);

const url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'Link inválido (use http:// ou https://)');

export const missaSchema = z.object({
  evento: z.enum(['natal', 'ano_novo']),
  dia: z.enum(['vespera', 'dia']),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido'),
  transmitida: z.boolean(),
  link_transmissao: url,
  observacao: texto(500),
  marcadores: z.array(z.enum(['missa_galo', 'libras', 'acessivel', 'coral'])).max(4).default([]),
});

export const localEnvioSchema = z.object({
  local_id: z.number().int().positive().nullable(),
  nome: texto(200).min(3, 'Informe o nome do local'),
  endereco: texto(300),
  missas: z.array(missaSchema).max(40),
});

export const envioSchema = z.object({
  paroquia_id: z.number().int().positive(),
  responsavel: texto(120).min(3, 'Informe o nome do responsável'),
  contato: texto(120).min(8, 'Informe um telefone ou e-mail'),
  observacao_geral: texto(1500),
  dados: z.object({ locais: z.array(localEnvioSchema).min(1).max(60) }),
  // envio pendente que abriu preenchido no formulário (este envio é a correção dele)
  origem_envio_id: z.string().uuid().nullable().optional(),
  // campo invisível contra robôs: precisa vir vazio
  site: z.string().max(0).optional(),
});

export type EnvioEntrada = z.infer<typeof envioSchema>;
