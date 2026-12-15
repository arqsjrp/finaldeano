-- Atualização 4: registro de atividades (log) de tudo o que é feito no site.
create table if not exists public.atividades (
  id         bigserial primary key,
  criado_em  timestamptz not null default now(),
  categoria  text not null,          -- envio | horarios | paroquia | capela | forania
  acao       text not null,          -- recebido, aprovado, rejeitado, excluido, editado, criado, ...
  descricao  text not null,          -- frase legível do que aconteceu
  autor      text not null default 'Administração',
  detalhes   jsonb not null default '{}'::jsonb   -- antes/depois e ids, para consulta
);
create index if not exists atividades_data_idx on public.atividades (criado_em desc);
create index if not exists atividades_categoria_idx on public.atividades (categoria, criado_em desc);

-- só o servidor acessa (sem política pública)
alter table public.atividades enable row level security;
grant select, insert on public.atividades to service_role;
grant usage, select on sequence public.atividades_id_seq to service_role;
