-- Atualização 3: lista de foranias (permite criar forania vazia, renomear e "excluir" sem apagar).
create table if not exists public.foranias (
  id        bigserial primary key,
  nome      text not null unique,
  ativo     boolean not null default true,  -- false = "excluída" pelo admin (oculta, pode ser restaurada)
  criado_em timestamptz not null default now()
);

-- traz as foranias que já estão nas paróquias
insert into public.foranias (nome)
select distinct forania from public.locais where forania is not null and forania <> ''
on conflict (nome) do nothing;

alter table public.foranias enable row level security;
drop policy if exists "leitura publica foranias" on public.foranias;
create policy "leitura publica foranias" on public.foranias for select using (true);

grant select, insert, update, delete on public.foranias to service_role;
grant usage, select on sequence public.foranias_id_seq to service_role;
