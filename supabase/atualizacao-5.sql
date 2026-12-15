-- Atualização 5: registro de atividades + marcadores das missas (Missa do Galo, Libras, acessível, coral).
-- Pode ser rodada mais de uma vez sem problema.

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


-- Rode depois do schema.sql. Pode ser rodado de novo sem problema (também serve de atualização
-- para quem já tinha criado o banco com a versão anterior).

alter table public.envios add column if not exists alteracoes jsonb not null default '[]';
alter table public.envios add column if not exists origem_envio_id uuid;
create unique index if not exists horarios_unico on public.horarios (local_id, evento, dia, hora);
-- marcadores da missa: missa_galo, libras, acessivel, coral
alter table public.horarios add column if not exists marcadores text[] not null default '{}';

-- Aprova um envio aplicando SOMENTE as alterações dele por cima do que já está publicado.
-- O que a paróquia não mexeu continua como está. Tudo numa transação.
--   adicionada -> insere o horário (se já existir no mesmo dia/hora, atualiza os detalhes)
--   alterada   -> atualiza transmissão/link/observação/marcadores
--   removida   -> apaga o horário
--   endereco   -> atualiza o endereço do local (o ponto do mapa é recalculado depois)
create or replace function public.aprovar_envio(p_envio uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_envio    public.envios%rowtype;
  v_alts     jsonb;
  v_dados    jsonb;
  v_alt      jsonb;
  v_m        jsonb;
  v_nome     text;
  v_local_id bigint;
  v_novos    jsonb := '{}'::jsonb;   -- nome do local novo -> id criado
  v_origem   uuid;
begin
  select * into v_envio from public.envios where id = p_envio for update;
  if not found then raise exception 'Envio não encontrado'; end if;
  if v_envio.status = 'aprovado' then raise exception 'Envio já está aprovado'; end if;

  v_alts  := coalesce(v_envio.alteracoes, '[]'::jsonb);
  v_dados := v_envio.dados;

  -- 1. cria os locais novos informados pela paróquia (uma vez por nome)
  for v_nome in
    select distinct a ->> 'local' from jsonb_array_elements(v_alts) a where nullif(a ->> 'local_id', '') is null
  loop
    select id into v_local_id from public.locais
     where paroquia_id = v_envio.paroquia_id and lower(nome) = lower(v_nome) limit 1;
    if v_local_id is null then
      insert into public.locais (tipo, nome, cidade, forania, endereco, paroquia_id)
      select 'capela', v_nome, p.cidade, p.forania,
             coalesce((select l ->> 'endereco' from jsonb_array_elements(v_dados -> 'locais') l
                        where nullif(l ->> 'local_id', '') is null and l ->> 'nome' = v_nome limit 1), ''),
             p.id
        from public.locais p where p.id = v_envio.paroquia_id
      returning id into v_local_id;
    end if;
    v_novos := v_novos || jsonb_build_object(v_nome, v_local_id);
  end loop;

  -- grava os ids criados no envio, para reenvios e reaplicações usarem o mesmo local
  if v_novos <> '{}'::jsonb then
    v_alts := (select jsonb_agg(case when nullif(a ->> 'local_id', '') is null and v_novos ? (a ->> 'local')
                                     then a || jsonb_build_object('local_id', v_novos -> (a ->> 'local')) else a end)
                 from jsonb_array_elements(v_alts) a);
    v_dados := jsonb_set(v_dados, '{locais}',
               (select coalesce(jsonb_agg(case when nullif(l ->> 'local_id', '') is null and v_novos ? (l ->> 'nome')
                                               then l || jsonb_build_object('local_id', v_novos -> (l ->> 'nome')) else l end), '[]'::jsonb)
                  from jsonb_array_elements(v_dados -> 'locais') l));
  end if;

  -- 2. aplica as alterações
  for v_alt in select * from jsonb_array_elements(v_alts) loop
    v_local_id := nullif(v_alt ->> 'local_id', '')::bigint;
    continue when v_local_id is null;

    -- capela sem paróquia passa a pertencer a esta
    update public.locais set paroquia_id = v_envio.paroquia_id
     where id = v_local_id and tipo = 'capela' and paroquia_id is null;

    if v_alt ->> 'tipo' = 'endereco' then
      update public.locais
         set endereco = v_alt ->> 'depois', lat = null, lng = null, geo_aprox = false
       where id = v_local_id and endereco is distinct from v_alt ->> 'depois';

    elsif v_alt ->> 'tipo' = 'removida' then
      v_m := v_alt -> 'missa';
      delete from public.horarios
       where local_id = v_local_id and evento = v_m ->> 'evento' and dia = v_m ->> 'dia' and hora = (v_m ->> 'hora')::time;

    else -- adicionada / alterada
      v_m := case when v_alt ->> 'tipo' = 'alterada' then v_alt -> 'depois' else v_alt -> 'missa' end;
      insert into public.horarios (paroquia_id, local_id, evento, dia, hora, transmitida, link_transmissao, observacao, marcadores, envio_id)
      values (v_envio.paroquia_id, v_local_id, v_m ->> 'evento', v_m ->> 'dia', (v_m ->> 'hora')::time,
              coalesce((v_m ->> 'transmitida')::boolean, false),
              coalesce(v_m ->> 'link_transmissao', ''), coalesce(v_m ->> 'observacao', ''),
              coalesce((select array_agg(x) from jsonb_array_elements_text(v_m -> 'marcadores') x), '{}'),
              v_envio.id)
      on conflict (local_id, evento, dia, hora) do update
        set transmitida = excluded.transmitida, link_transmissao = excluded.link_transmissao,
            observacao = excluded.observacao, marcadores = excluded.marcadores,
            envio_id = excluded.envio_id, paroquia_id = excluded.paroquia_id;
    end if;
  end loop;

  -- 3. envios pendentes que este corrigiu (cadeia de correções) deixam de valer
  v_origem := v_envio.origem_envio_id;
  while v_origem is not null loop
    update public.envios set status = 'substituido', revisado_em = now()
     where id = v_origem and status = 'pendente';
    select origem_envio_id into v_origem from public.envios where id = v_origem;
  end loop;

  update public.envios
     set status = 'aprovado', revisado_em = now(), alteracoes = v_alts, dados = v_dados
   where id = v_envio.id;
end;
$$;

revoke all on function public.aprovar_envio(uuid) from public, anon, authenticated;

-- Permissões da chave secreta do servidor (service_role). Projetos novos do Supabase não concedem isso sozinhos.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.locais, public.envios, public.horarios to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.aprovar_envio(uuid) to service_role;
