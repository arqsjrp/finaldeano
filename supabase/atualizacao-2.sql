-- Atualização 2: paróquias e capelas podem ser "excluídas" sem apagar do banco (ficam ocultas e podem ser restauradas).
alter table public.locais add column if not exists ativo boolean not null default true;
