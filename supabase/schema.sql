-- Esquema do banco (Supabase / Postgres)
-- Rode este arquivo inteiro no SQL Editor do Supabase. Depois rode supabase/seed.sql.

-- Paróquias e capelas
create table if not exists public.locais (
  id           bigserial primary key,
  wp_id        integer unique,                -- id no site da Arquidiocese (null para locais criados pelo cadastro)
  tipo         text not null check (tipo in ('paroquia', 'capela')),
  nome         text not null,
  cidade       text not null default '',
  forania      text,
  endereco     text not null default '',
  cep          text not null default '',
  telefone     text not null default '',
  paroco       text not null default '',
  link         text not null default '',
  paroquia_id  bigint references public.locais(id) on delete set null,  -- capela -> paróquia
  lat          double precision,
  lng          double precision,
  geo_aprox    boolean not null default false,  -- coordenada é só o centro do bairro/cidade
  ativo        boolean not null default true,   -- false = "excluído" pelo admin (oculto, mas continua no banco)
  criado_em    timestamptz not null default now()
);
create index if not exists locais_paroquia_idx on public.locais (paroquia_id);

-- Cada envio do formulário. "dados" guarda a versão completa enviada.
create table if not exists public.envios (
  id               uuid primary key default gen_random_uuid(),
  paroquia_id      bigint not null references public.locais(id) on delete cascade,
  responsavel      text not null,
  contato          text not null,
  observacao_geral text not null default '',
  dados            jsonb not null,                 -- versão completa enviada (consulta)
  alteracoes       jsonb not null default '[]',    -- o que muda em relação ao publicado (é o que a aprovação aplica)
  origem_envio_id  uuid,                           -- envio pendente que este corrige
  status           text not null default 'pendente'
                   check (status in ('pendente', 'aprovado', 'rejeitado', 'substituido')),
  motivo           text not null default '',
  criado_em        timestamptz not null default now(),
  revisado_em      timestamptz
);
create index if not exists envios_status_idx on public.envios (status, criado_em desc);
create index if not exists envios_paroquia_idx on public.envios (paroquia_id, criado_em desc);

-- Horários publicados (somente os aprovados)
create table if not exists public.horarios (
  id                bigserial primary key,
  paroquia_id       bigint not null references public.locais(id) on delete cascade,
  local_id          bigint not null references public.locais(id) on delete cascade,
  evento            text not null check (evento in ('natal', 'ano_novo')),
  dia               text not null check (dia in ('vespera', 'dia')),
  hora              time not null,
  transmitida       boolean not null default false,
  link_transmissao  text not null default '',
  observacao        text not null default '',
  envio_id          uuid references public.envios(id) on delete set null
);
create index if not exists horarios_evento_idx on public.horarios (evento, dia, hora);
create index if not exists horarios_paroquia_idx on public.horarios (paroquia_id);

-- Segurança: o site acessa o banco só pelo servidor (chave service_role).
-- Com RLS ligado e apenas leitura pública, a chave anon não consegue gravar nada.
alter table public.locais   enable row level security;
alter table public.envios   enable row level security;
alter table public.horarios enable row level security;

drop policy if exists "leitura publica locais" on public.locais;
create policy "leitura publica locais" on public.locais for select using (true);
drop policy if exists "leitura publica horarios" on public.horarios;
create policy "leitura publica horarios" on public.horarios for select using (true);
-- envios: sem política => só a service_role acessa (contém nome e contato do responsável)

-- A função aprovar_envio está em supabase/funcoes.sql (rode depois deste arquivo).
