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
  dados            jsonb not null,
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

-- Aprova um envio: substitui os horários publicados da paróquia pelos do envio,
-- cria locais novos informados pela paróquia e atualiza endereços corrigidos.
-- Tudo numa transação.
create or replace function public.aprovar_envio(p_envio uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_envio   public.envios%rowtype;
  v_local   jsonb;
  v_missa   jsonb;
  v_local_id bigint;
begin
  select * into v_envio from public.envios where id = p_envio for update;
  if not found then raise exception 'Envio não encontrado'; end if;
  if v_envio.status not in ('pendente', 'rejeitado', 'substituido') then
    raise exception 'Envio já está %', v_envio.status;
  end if;

  delete from public.horarios where paroquia_id = v_envio.paroquia_id;

  for v_local in select * from jsonb_array_elements(v_envio.dados -> 'locais') loop
    v_local_id := nullif(v_local ->> 'local_id', '')::bigint;

    if v_local_id is null then
      -- local novo informado pela paróquia
      insert into public.locais (tipo, nome, cidade, forania, endereco, paroquia_id)
      select 'capela', v_local ->> 'nome', p.cidade, p.forania, coalesce(v_local ->> 'endereco', ''), p.id
      from public.locais p where p.id = v_envio.paroquia_id
      returning id into v_local_id;
      -- grava o id criado no envio, para reenvios futuros reaproveitarem o mesmo local
      v_envio.dados := jsonb_set(
        v_envio.dados, '{locais}',
        (select jsonb_agg(case when e = v_local then e || jsonb_build_object('local_id', v_local_id) else e end)
           from jsonb_array_elements(v_envio.dados -> 'locais') e));
    else
      -- capela sem vínculo passa a pertencer a esta paróquia
      update public.locais set paroquia_id = v_envio.paroquia_id
       where id = v_local_id and tipo = 'capela' and paroquia_id is null;
      -- endereço corrigido pela paróquia
      if coalesce(v_local ->> 'endereco', '') <> '' then
        update public.locais
           set endereco = v_local ->> 'endereco',
               lat = case when endereco is distinct from v_local ->> 'endereco' then null else lat end,
               lng = case when endereco is distinct from v_local ->> 'endereco' then null else lng end,
               geo_aprox = case when endereco is distinct from v_local ->> 'endereco' then false else geo_aprox end
         where id = v_local_id;
      end if;
    end if;

    for v_missa in select * from jsonb_array_elements(coalesce(v_local -> 'missas', '[]'::jsonb)) loop
      insert into public.horarios (paroquia_id, local_id, evento, dia, hora, transmitida, link_transmissao, observacao, envio_id)
      values (
        v_envio.paroquia_id, v_local_id,
        v_missa ->> 'evento', v_missa ->> 'dia', (v_missa ->> 'hora')::time,
        coalesce((v_missa ->> 'transmitida')::boolean, false),
        coalesce(v_missa ->> 'link_transmissao', ''),
        coalesce(v_missa ->> 'observacao', ''),
        v_envio.id);
    end loop;
  end loop;

  -- envios anteriores desta paróquia deixam de valer
  update public.envios set status = 'substituido', revisado_em = coalesce(revisado_em, now())
   where paroquia_id = v_envio.paroquia_id and id <> v_envio.id
     and (status = 'aprovado' or (status = 'pendente' and criado_em <= v_envio.criado_em));

  update public.envios set status = 'aprovado', revisado_em = now(), dados = v_envio.dados
   where id = v_envio.id;
end;
$$;

revoke all on function public.aprovar_envio(uuid) from public, anon, authenticated;
