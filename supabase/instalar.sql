-- Instalação completa: tabelas, função de aprovação e paróquias/capelas.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode ser rodado de novo sem perder dados.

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


-- Gerado por scripts/gerar-seed.mjs a partir do site da Arquidiocese. Rode no SQL Editor do Supabase depois do schema.sql.
insert into public.locais (wp_id, tipo, nome, cidade, forania, endereco, cep, telefone, paroco, link, lat, lng, geo_aprox) values
(88951, 'paroquia', 'Paróquia Santuário Nossa Senhora da Paz', 'Bálsamo', 'Beata Assunta Marchetti', 'Rua Rio Grande do Sul, nº 359 – Centro Bálsamo-SP – 15.140-000', '15.140-000', '(17) 3264-1144', 'Padre Geraldo Fernandes Neto', 'https://arquidiocesesjrp.org.br/paroquia-santuario-nossa-senhora-da-paz-balsamo-sp/', -20.7356133, -49.5839234, false),
(88944, 'paroquia', 'Paróquia Santo Antônio de Pádua', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Frei Justino D''Giorgio, 2451 – São Francisco Mirassol / SP', '', '(17) 3242-8436', 'Padre Patrick Márcio de Oliveira', 'https://arquidiocesesjrp.org.br/paroquia-santo-antonio-de-padua-mirassol-sp/', -20.8326698, -49.4922829, true),
(88938, 'paroquia', 'Paróquia Santa Luzia', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Abílio Bergantini, nº 3491 – Regissol Mirassol-SP – 15.133-362', '15.133-362', '(17) 3242-6658', 'Padre Tiago Henrique da Silva Medeiros', 'https://arquidiocesesjrp.org.br/paroquia-santa-luzia-mirassol-sp/', -20.8042299, -49.4952804, false),
(88928, 'paroquia', 'Paróquia Nossa Senhora do Carmo', 'Mirassol', 'Beata Assunta Marchetti', 'Praça Dr. José Sicard, S/N – São José Mirassol /SP', '', '', 'Padre Gerson Carlos Cavallin', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-carmo-2/', -20.8195198, -49.5345827, true),
(88920, 'paroquia', 'Paróquia Santa Rita de Cássia', 'Mirassol', 'Beata Assunta Marchetti', 'Rua dos Fleury, nº 3370 – Jardim Santa Rita Mirassol-SP – 15.138-194', '15.138-194', '(17) 2122-3202', 'Padre Wagner Pascoal Gonçalves', 'https://arquidiocesesjrp.org.br/paroquia-santa-rita-de-cassia-mirassol-sp/', -20.8255174, -49.4983746, false),
(88908, 'paroquia', 'Paróquia São Pedro Apóstolo', 'Mirassol', 'Beata Assunta Marchetti', 'Praça Dr. Anisio José Moreira, nº 2295 – Centro Mirassol-SP – 15.130-069', '15.130-069', '(17) 3242-2019', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/paroquia-sao-pedro-apostolo-mirassol-sp/', -20.8169806, -49.5127152, false),
(88898, 'paroquia', 'Paróquia São Benedito', 'Jaci', 'Beata Assunta Marchetti', 'Praça Dom Lafayete, s/n – Centro Jaci-SP – 15.155-000', '15.155-000', '(17) 99164-8729', 'Frei Joel Marcos de Oliveira', 'https://arquidiocesesjrp.org.br/paroquia-sao-benedito-jaci-sp/', -20.94, -49.5884106, true),
(88892, 'paroquia', 'Paróquia Nossa Senhora Aparecida', 'Nipoã', 'Monsenhor Ângelo Angioni', 'Rua Rio de Janeiro, nº 542 – Centro Nipoã-SP – 15.240-041', '15.240-041', '(17) 93639-5150', 'Padre Edvando Marcos Barufe', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-aparecida-nipoa-sp/', -20.9158608, -49.7818362, false),
(88884, 'paroquia', 'Paróquia Santo Antônio de Pádua', 'Poloni', 'Beata Assunta Marchetti', 'Rua Rui Barbosa, nº 245 – Centro Poloni-SP – 15.160-000', '15.160-000', '(17) 99745-9717', 'Pe. Marivaldo Antônio Dugnani Bezerra Júnior', 'https://arquidiocesesjrp.org.br/paroquia-santo-antonio-de-padua-poloni-sp/', -20.7836955, -49.8149752, true),
(88870, 'paroquia', 'Paróquia Nossa Senhora de Fátima', 'Monte Aprazível', 'Beata Assunta Marchetti', 'Rua Francisco de Assis, 132 – Vila Araújo Monte Aprazível / SP', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-de-fatima-2/', -20.7753727, -49.7066049, false),
(88855, 'paroquia', 'Paróquia Senhor Bom Jesus', 'Monte Aprazível', 'Beata Assunta Marchetti', 'Praça Cônego Laurentino Alvarez, 79 – Centro Monte Aprazível / SP', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/paroquia-senhor-bom-jesus-2/', -20.7625702, -49.7088402, true),
(88847, 'paroquia', 'Paróquia Nossa Senhora Aparecida', 'Neves Paulista', 'Beata Assunta Marchetti', 'Rua 21 de Abril, nº 399 – Centro Neves Paulista-SP – 15.120-049', '15.120-049', '(17) 3271-0968', 'Padre José Vinci', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-aparecida-neves-paulista-sp/', -20.842992, -49.635767, true),
(88843, 'paroquia', 'Paróquia Santo Antônio de Pádua', 'Mirassolândia', 'Santo Antônio de Pádua', 'Praça José Brigatti Massaro, nº 413 – Centro Mirassolândia-SP – 15.145-015', '15.145-015', '(17) 99749-3614', 'Padre Evandro Luis Landri', 'https://arquidiocesesjrp.org.br/paroquia-santo-antonio-de-padua-mirassolandia-sp/', -20.6170177, -49.464216, false),
(88838, 'paroquia', 'Paróquia Santa Terezinha do Menino Jesus', 'Orindiúva', 'Senhor Bom Jesus dos Castores', 'Rua Alfredo Toledo, nº 556 – Centro Orindiúva-SP – 15.480-023', '15.480-023', '(17) 99645-3156', 'Padre Rafael Prudêncio', 'https://arquidiocesesjrp.org.br/paroquia-santa-terezinha-do-menino-jesus-orindiuva-sp/', -20.1824186, -49.3509651, false),
(88830, 'paroquia', 'Paróquia São Sebastião', 'Ipiguá', 'Santo Antônio de Pádua', 'Praça da Matriz, S/N – Centro Ipiguá / SP', '', '', 'Padre Thiago Fernades Batista', 'https://arquidiocesesjrp.org.br/paroquia-sao-sebastiao-ipigua/', -20.6561669, -49.3888007, false),
(88826, 'paroquia', 'Paróquia São Sebastião', 'Altair', 'Senhor Bom Jesus dos Castores', 'Rua Dois, 290 – Centro Altair / SP', '', '(17) 3889-1112', 'Padre Nilson de Paula Resende', 'https://arquidiocesesjrp.org.br/paroquia-sao-sebastiao-altair/', -20.5238955, -49.0606135, true),
(88814, 'paroquia', 'Paróquia São João Batista', 'Palestina', 'Senhor Bom Jesus dos Castores', 'Rua Siqueira Campos, 260 – Centro Palestina / SP', '', '', 'Padre Rivaldo Celson Alves', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-batista-palestina/', -20.3898567, -49.4352597, false),
(88800, 'paroquia', 'Paróquia São João Batista', 'Onda Verde', 'Senhor Bom Jesus dos Castores', 'Rua Ouro Branco, S/N – Bairro Centro Onda Verde / SP', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-batista-ondaverde/', -20.6102318, -49.2971675, false),
(88793, 'paroquia', 'Paróquia Nossa Senhora D''Abadia', 'Icém', 'Senhor Bom Jesus dos Castores', 'Praça Nossa Senhora D''Abadia, S/N – Bairro Centro Icém / SP', '', '(17) 3282-2434', 'Padre Nilson de Paula Resende', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-dabadia-icem/', -20.3413375, -49.1980784, false),
(88774, 'paroquia', 'Paróquia São Benedito', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Rua 15 de Novembro, nº 575 – Centro Nova Granada-SP – 15.440-000', '15.440-000', '(17) 3262-1039', 'Padre José Carlos Siqueira', 'https://arquidiocesesjrp.org.br/paroquia-sao-benedito-nova-granada-sp/', -20.5325564, -49.3175582, false),
(88763, 'paroquia', 'Paróquia São Pedro', 'Ubarana', 'Monsenhor Ângelo Angioni', 'Rua São Pedro, nº 529 – Centro Ubarana-SP – 15.225-043', '15.225-043', '(17) 3807-2028', 'Padre Rubens Carlos Severino Sobrinho', 'https://arquidiocesesjrp.org.br/paroquia-sao-pedro-ubarana-sp/', -21.1656091, -49.7180447, false),
(88760, 'paroquia', 'Paróquia São José', 'Adolfo', 'Monsenhor Ângelo Angioni', 'Rua Fernão Dias, nº 658 – Centro Adolfo-SP – 15.230-009', '15.230-009', '(17) 3814-1114', 'Padre Mateus Benvenido Alves Esteves Vigário Paroquial – Padre Bruno Cardoso Lopes', 'https://arquidiocesesjrp.org.br/paroquia-sao-jose-adolfo-sp/', -21.2383622, -49.6418364, false),
(88748, 'paroquia', 'Paróquia São José', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Avenida Joaquim Moreira da Silva, 1641 – Bairro São José José Bonifácio / SP', '', '(17) 3245-3457', 'Padre Mauro Ziat Pereira Vigário Paroquial – Padre José Maurício Rodrigues da Silva', 'https://arquidiocesesjrp.org.br/paroquia-sao-jose-josebonifacio/', -21.0675762, -49.6711441, false),
(88726, 'paroquia', 'Paróquia São João Batista', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Praça Marechal Deodoro da Fonseca, nº 161 – Centro José Bonifácio-SP – 15.200-013', '15.200-013', '(17) 3245-1306', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-batista-jose-bonifacio-sp/', -21.055062, -49.689233, true),
(88651, 'paroquia', 'Paróquia Sagrada Famíia e Santos Reis', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Rua Ernesto Zanusso S/N – Bairro Carlos Cassetari José Bonifácio / SP', '', '(17) 3265-1660', 'Padre Handerson Ribeiro de Almeida', 'https://arquidiocesesjrp.org.br/paroquia-sagrada-famiia-e-santos-reis-josebonifacio/', -21.0468247, -49.679855, false),
(88645, 'paroquia', 'Paróquia Imaculado Coração de Maria', 'Mendonça', 'Monsenhor Ângelo Angioni', 'Rua Santos Dumont, nº 791 – Centro Mendonça-SP – 15.230-009', '15.230-009', '(17) 99680-1343', 'Padre Mateus Benvenido Alves Esteves Vigário Paroquial – Padre Bruno Cardoso Lopes Diácono – Diác. Odecir Fiaschi', 'https://arquidiocesesjrp.org.br/paroquia-imaculado-coracao-de-maria-mendonca-sp/', -21.1834696, -49.5811114, false),
(88617, 'paroquia', 'Paróquia Senhor Bom Jesus', 'Potirendaba', 'Nossa Senhora Aparecida', 'Av. Barão do Rio Branco, 656 – Bairro Centro Potirendaba / SP', '', '(17) 3249-1208', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/paroquia-senhor-bom-jesus-potirendaba/', -21.0434633, -49.3791061, false),
(88598, 'paroquia', 'Paróquia São Sebastião', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Rua da Liberdade, s/n – Centro Guapiaçu-SP – 15.110-000', '15.110-000', '(17) 98213-8080', 'Padre Marcos Antônio Mocci Diácono: Diác. Milton Lima dos Santos', 'https://arquidiocesesjrp.org.br/paroquia-sao-sebastiao-guapiacu-sp/', -20.7949882, -49.2216644, false),
(88580, 'paroquia', 'Paróquia São Sebastião', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Rua Castro Alves, nº 167 – Centro Bady Bassitt-SP – 15.115-014', '15.115-014', '(17) 3258-1191', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/paroquia-sao-sebastiao-bady-bassitt-sp/', -20.9174671, -49.4486022, false),
(88562, 'paroquia', 'Paróquia Santa Isabel', 'Uchôa', 'Nossa Senhora Aparecida', 'Praça João Birolli Neto, s/n – Centro Uchoa-SP – 15.890-000', '15.890-000', '(17) 3826-1344', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/paroquia-santa-isabel-uchoa-sp/', -20.9533335, -49.1759736, false),
(88484, 'paroquia', 'Paróquia São Luiz de Gonzaga', 'Cedral', 'Nossa Senhora Aparecida', 'Praça São Luiz Gonzaga, nº 247 – Centro Cedral-SP – 15.895-015', '15.895-015', '(17) 3266-1279', 'Padre Luiz Rogério Morelli', 'https://arquidiocesesjrp.org.br/paroquia-sao-luiz-de-gonzaga-cedral-sp/', -20.9028433, -49.2699665, true),
(88446, 'paroquia', 'Paróquia Nossa Senhora Aparecida', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Praça Padre João Nolte, s/n – Centro Nova Aliança-SP – 15.210-017', '15.210-017', '(17) 98803-9983', 'Padre Carlos Eduardo Pereira Nascimento Vigário Paroquial – Padre Aldenir Rodrigues Ribeiro', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-aparecida-nova-alianca-sp/', -21.0163728, -49.4981128, true),
(88441, 'paroquia', 'Paróquia São Benedito', 'São José do Rio Preto', 'São José', 'Praça Conego Lauro de Souza Gurgel, s/n – Vila Ercília São José do Rio Preto-SP – 15.013-105', '15.013-105', '(17) 3353-7377', 'Padre Joseph Raj Arockiya Samy', 'https://arquidiocesesjrp.org.br/paroquia-sao-benedito-s-j-rio-preto-sp/', -20.8147712, -49.3705778, false),
(88438, 'paroquia', 'Paróquia Imaculado Coração de Maria', 'São José do Rio Preto', 'São José', 'Rua Paulo Setúbal, nº 246 – Santa Cruz São José do Rio Preto-SP – 15.014-160', '15.014-160', '(17) 3512-3728', 'Padre Oscar Donizeti Clemente Diácono – Diác. Milton Restivo', 'https://arquidiocesesjrp.org.br/paroquia-imaculado-coracao-de-maria-s-j-rio-preto-sp/', -20.817742, -49.3742306, false),
(88430, 'paroquia', 'Paróquia Imaculada Conceição de Nossa Senhora', 'São José do Rio Preto', 'São Judas Tadeu', 'Avenida Pedro Álvares Cabral, s/n – Parque Estoril São José do Rio Preto-SP – 15.085-235', '15.085-235', '(17) 3226-2818', 'Padre Luciano Lídio da Silva', 'https://arquidiocesesjrp.org.br/paroquia-imaculada-conceicao-de-nossa-senhora-s-j-rio-preto-sp/', -20.8358888, -49.3819436, true),
(88428, 'paroquia', 'Paróquia Santa Luzia', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Sírio Libanesa, nº 1004 – Vila São Joaquim São José do Rio Preto-SP – 15.084-130', '15.084-130', '(17) 3227-2677', 'Padre Rafael Rodrigo Domingos de Oliveira', 'https://arquidiocesesjrp.org.br/paroquia-santa-luzia-s-j-rio-preto-sp/', -20.8266143, -49.3756093, false),
(88419, 'paroquia', 'Paróquia Santa Mônica', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Dr. Plínio Constantini S/N – Bairro Cidade Jardim São José do Rio Preto / SP', '', '(17) 3364-8219', 'Frei Rafael Manrique Arija, OSA', 'https://arquidiocesesjrp.org.br/paroquia-santa-monica-sjriopreto/', -20.8451387, -49.3665685, false),
(88415, 'paroquia', 'Paróquia Santa Rita de Cássia', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Rafael Vernucci, nº68 – Bairro Vila Santa Maria São José do Rio Preto-SP – 15.080-250', '15.080-250', '(17) 3227-0534', 'Frei Júlio Fabiano Rodrigues, OSA Vigário Paroquial – Frei Pelayo Moreno Palácios, OSA', 'https://arquidiocesesjrp.org.br/paroquia-santa-rita-de-cassia-s-j-rio-preto-sp/', -20.8299263, -49.364621, false),
(88412, 'paroquia', 'Paróquia São Pedro e São Paulo', 'São José do Rio Preto', 'São Judas Tadeu', 'Avenida Major Léo Lerro, nº 1955 – Jardim Vitória Régia São José do Rio Preto-SP – 15.075-190', '15.075-190', '(17) 3218-3433', 'Padre Rogério Corrêa', 'https://arquidiocesesjrp.org.br/paroquia-sao-pedro-e-sao-paulo-s-j-rio-preto-sp/', -20.821809, -49.3517218, false),
(88403, 'paroquia', 'Paróquia Cristo Rei', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Antônio Homsi, nº 475 – Cristo Rei São José do Rio Preto-SP – 15.076-530', '15.076-530', '(17) 3218-2300', 'Padre Amauri Bazotti', 'https://arquidiocesesjrp.org.br/paroquia-cristo-rei-s-j-rio-preto-sp/', -20.835234, -49.3492841, false),
(88399, 'paroquia', 'Paróquia Santa Edwiges', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Maria Ceron Volpe, 1580 – Bairro Vila Toninho São José do Rio Preto / SP', '', '(17) 3238-1352', 'Padre Marcos Vinicius Cavallini', 'https://arquidiocesesjrp.org.br/paroquia-santa-edwiges-sjriopreto/', -20.8512546, -49.3404094, false),
(88396, 'paroquia', 'Paróquia Santuário São Judas Tadeu', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua José Bonifácio, 1598 – Bairro Jardim Roseiral São José do Rio Preto / SP', '', '(17) 3215-9201', 'Padre Carlos César Perpétuo Ciol Vigário Paroquial – Padre Luiz Donizeti Caputo', 'https://arquidiocesesjrp.org.br/paroquia-santuario-sao-judas-tadeu-sjriopreto/', -20.8166457, -49.3694406, false),
(88385, 'paroquia', 'Paróquia São Francisco de Assis', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Ruither Moreira Rodrigues, 1087 – Bairro São Francisco São José do Rio Preto / SP', '', '(17) 3216-1117', 'Padre Alexandre Ferreira dos Santos', 'https://arquidiocesesjrp.org.br/paroquia-sao-francisco-de-assis-sjriopreto/', -20.8434988, -49.3790952, false),
(88373, 'paroquia', 'Paróquia Santa Apolônia', 'Engenheiro Schmitt', 'Nossa Senhora do Carmo', 'Praça Santa Apolônia, s/n – Distrito Engenheiro Schmitt São José do Rio Preto-SP – 15.104-032', '15.104-032', '(17) 3808-1300', 'Padre Aledrandre José Marques de Andrade Vigário Paroquial – Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/paroquia-santa-apolonia-engenheiro-schmitt-sjrp-sp/', -20.8678558, -49.3104613, false),
(88360, 'paroquia', 'Paróquia São Sebastião', 'Talhados', 'Nossa Senhora do Carmo', 'Rua Alberto Vetorazzo, 137 – Distrito de Talhado São José do Rio Preto / SP', '', '(17) 98133-9373', 'Padre Andrés González Mejia', 'https://arquidiocesesjrp.org.br/paroquia-sao-sebastiao-talhados/', -20.7072522, -49.2947908, false),
(88355, 'paroquia', 'Paróquia São João Paulo II', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Walter Pavão, nº 1390 – Residencial Luz da Esperança São José do Rio Preto-SP – 15.056.800', '', '(17) 99165-6520', 'Padre João Carlos dos Santos', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-paulo-ii-s-j-rio-preto-sp/', -20.7715434, -49.3205456, false),
(88349, 'paroquia', 'Paróquia Maria Mãe de Deus', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Prof. Maria Faria de Vasconcelos, nº 650 – Jardim Yolanda São José do Rio Preto-SP – 15.061-515', '15.061-515', '(17) 3224-6011', 'Padre Alessandro Lopes', 'https://arquidiocesesjrp.org.br/paroquia-maria-mae-de-deus-s-j-rio-preto-sp/', -20.8085447, -49.3520074, false),
(88343, 'paroquia', 'Paróquia Nossa Senhora de Czestochowa', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Cézar Pudim, nº 1111 – Jardim João Paulo II São José do Rio Preto-SP – 15.051-010', '15.051-010', '(17) 3225-5719', 'Padre Durvano Aparecido Dourado Porto Diácono – Diác. Clóvis José Ribeiro', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-de-czestochowa-s-j-rio-preto-sp/', -20.7722564, -49.3651665, true),
(88340, 'paroquia', 'Paróquia Santo Antônio de Lisboa', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Guanabara, 319 – Bairro Jardim Fuscaldo São José do Rio Preto / SP', '', '(17) 3223-4129', 'Padre Rafael Henrique dos Santos', 'https://arquidiocesesjrp.org.br/paroquia-santo-antonio-de-lisboa-sjriopreto/', -20.8051501, -49.3631975, false),
(88331, 'paroquia', 'Paróquia Nossa Senhora do Carmo', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Cristóvão Colombo, nº 935 – Jardim América São José do Rio Preto-SP – 15.055-000', '15.055-000', '(17) 3224-0170', 'Padre José Mendes de Carvalho Júnior', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-carmo-s-j-rio-preto-sp/', -20.7949389, -49.3674511, false),
(88325, 'paroquia', 'Paróquia Nossa Senhora do Brasil', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Virgílio Dias de Castro – Bairro São Deocleciano São José do Rio Preto / SP', '', '(17) 3224-5616', 'Padre Ernesto Pedro de Oliveira Rosa Vigário Paroquial – Padre Geomar Alves dos Santos', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-brasil-sjriopreto/', -20.7909239, -49.3445177, false),
(88322, 'paroquia', 'Paróquia Nossa Senhora de Fátima', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Prof. Francisco Felipe Caputo, nº 550 – Bairro Jardim Nazareth São José do Rio Preto-SP – 15.054-030', '15.054-030', '(17) 99648-6707', 'Padre Fernando Renato Salzillo Pereira Diácono – Diác. Bruno Carlos Voltani', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-de-fatima-s-j-rio-preto-sp/', -20.7832433, -49.3625254, false),
(88308, 'paroquia', 'Paróquia Nossa Senhora do Rosário de Pompéia', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Rubens Scrignolli, nº 1015 -Jardim Bosque da Felicidade São José do Rio Preto-SP – 15.053-390', '15.053-390', '(17) 99135-6875', 'Padre Antônio Jorge do Amor Divino Diácono – Diác. Carlos Alberto de Oliveira', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-rosario-de-pompeia-s-j-rio-preto-sp/', -20.7747212, -49.3567784, false),
(88302, 'paroquia', 'Paróquia Nossa Senhora das Lágrimas', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Jaguaré, nº 795 – Jardim Urupês São José do Rio Preto-SP – 15.051-040', '15.051-040', '(17) 3215-6825', 'Padre Paulo Henrique de Castro Diáconos: Diácono Elcio Rubio Aguiar Diácono Paulo de Oliveira e Souza Junior Diácono Edmilson Alves', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-das-lagrimas-s-j-rio-preto-sp/', -20.7731895, -49.3726623, false),
(88295, 'paroquia', 'Paróquia Nossa Senhora do Santíssimo Sacramento Mont Serrat', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua José Nogueira Carvalho, nº 295 – Vila Maceno São José do Rio Preto-SP – 15.060-100', '15.060-100', '(17) 3224-5584', 'Padre Antônio Valdecir Dezidério', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-santissimo-sacramento-mont-serrat-s-j-rio-preto-sp/', null, null, false),
(88219, 'paroquia', 'Paróquia Santo Antônio de Pádua', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Natalina Cais da Silva, 141 – Bairro Jardim Santo Antônio São José do Rio Preto / SP', '', '(17) 3236-8593', 'Padre Pedro Henrique Sant''Ana Machado', 'https://arquidiocesesjrp.org.br/paroquia-santo-antonio-de-padua-sjriopreto/', -20.7600821, -49.3974536, true),
(88213, 'paroquia', 'Paróquia São Mateus', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Sadalla Abrão Zainum, nº 70 – Residêncial Dom Lafayette Libâno São José do Rio Preto-SP – 15.046-100', '15.046-100', '(17) 3217-4875', '', 'https://arquidiocesesjrp.org.br/paroquia-sao-mateus-s-j-rio-preto-sp/', null, null, false),
(88205, 'paroquia', 'Paróquia São João Apóstolo e Nossa Senhora das Dores', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Evaristo Ferreira Cabral, nº 1365 – Jardim Planalto São José do Rio Preto-SP – 15.046-613', '15.046-613', '(17) 3236-3991', 'Padre Rafael Dalben Ferrarez', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-apostolo-e-nossa-senhora-das-dores-s-j-rio-preto-sp/', -20.7642308, -49.388146, false),
(88201, 'paroquia', 'Paróquia Nossa Senhora Aparecida', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua 19 de Março, nº 1321 – Jardim Maria Lúcia São José do Rio Preto-SP – 15.047-105', '15.047-105', '(17) 3217-4649', 'Padre Júlio César Sanches Lázaro Diácono: Diác. Zacarias Bernardo de Lima', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-aparecida-s-j-rio-preto-sp/', -20.7691446, -49.4076873, false),
(88192, 'paroquia', 'Paróquia Sagrado Coração de Jesus', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Adanilo Graciani Pimentel, nº155 – Bairro Jardim Itapema São José do Rio Preto-SP – 15.045-339', '15.045-339', '(17) 99127-4270', 'Padre Francisco Aparecido Rodrigues', 'https://arquidiocesesjrp.org.br/paroquia-sagrado-coracao-de-jesus-s-j-rio-preto-sp/', -20.7832375, -49.3922895, false),
(88190, 'paroquia', 'Paróquia Divino Espírito Santo', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Avenida Alberto Olivieri, nº 2841 – Jardim das Laranjeiras São José do Rio Preto-SP – 15.041-235', '15.041-235', '(17) 3236-4581', 'Padre Rodrigo Cardoso', 'https://arquidiocesesjrp.org.br/paroquia-divino-espirito-santo-s-j-rio-preto-sp/', -20.7918206, -49.4138506, false),
(88184, 'paroquia', 'Paróquia São Vicente de Paulo', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Thomaz Antônio Gonzaga, nº 155 – Solo Sagrado São José do Rio Preto-SP – 15.044-520', '15.044-520', '(17) 3217-7235', 'Padre Edvaldo Rosário Calazans', 'https://arquidiocesesjrp.org.br/paroquia-sao-vicente-de-paulo-s-j-rio-preto-sp/', -20.7801412, -49.4192433, false),
(88177, 'paroquia', 'Paróquia Santuário Nossa Senhora das Graças', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Dr. Waldemiro Naffah, nº 105 – Bairro Jardim Belo Horizonte São José do Rio Preto- SP – 15.041-011', '15.041-011', '(17) 3236-7711', 'Padre Aparecido Roberto de Souza', 'https://arquidiocesesjrp.org.br/paroquia-santuario-nossa-senhora-das-gracas-s-j-rio-preto-sp/', -20.7949013, -49.4167815, false),
(88169, 'paroquia', 'Paróquia Santo Expedito', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua José Elias Abrahão, nº 65 – Residencial Gabriela São José do Rio Preto-SP – 15.042-067', '15.042-067', '', 'Padre Cândido Fernandes Perez', 'https://arquidiocesesjrp.org.br/paroquia-santo-expedito-s-j-rio-preto-sp/', -20.7912556, -49.4280622, false),
(88165, 'paroquia', 'Paróquia Jesus Bom Pastor e São Sebastião', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Avenida Tanabi, nº 3330 – Bairro Eldorado São José do Rio Preto-SP – 15.043-460', '15.043-460', '(17) 3236-4506', 'Padre Natalício Nascimento dos Santos Diácono Francisco Henrique Risse Pontello', 'https://arquidiocesesjrp.org.br/paroquia-jesus-bom-pastor-e-sao-sebastiao-s-j-rio-preto-sp/', -20.79197, -49.4074337, false),
(88159, 'paroquia', 'Paróquia São João Batista e Santuário das Almas', 'São José do Rio Preto', 'São José', 'Rua Catanduva, nº 750 – Bairro Jardim Canaã São José do Rio Preto-SP – 15.030-110', '15.030-110', '(17) 3364-8983', '', 'https://arquidiocesesjrp.org.br/paroquia-sao-joao-batista-e-santuario-das-almas-s-j-rio-preto-sp/', -20.8060799, -49.4018784, false),
(88157, 'paroquia', 'Paróquia Santuário Nossa Senhora do Perpétuo Socorro', 'São José do Rio Preto', 'São José', 'Rua Frits Jacobs, nº 3131 – Jardim Santos Dumont São José do Rio Preto-SP – 15.020-030', '15.020-030', '(17) 3232-1376', 'Padre José Irineu Vendrami', 'https://arquidiocesesjrp.org.br/paroquia-santuario-nossa-senhora-do-perpetuo-socorro-s-j-rio-preto-sp/', -20.8157147, -49.3994105, false),
(88153, 'paroquia', 'Paróquia Santa Terezinha do Menino Jesus', 'São José do Rio Preto', 'São José', 'Praça Santa Terezinha, nº 566 – Bairro Vila Esplanada São José do Rio Preto-SP – 15.030-545', '15.030-545', '(17) 99183-8838', 'Padre José Aparecido Gonzaga Diácono Luís Antônio Feltrin', 'https://arquidiocesesjrp.org.br/paroquia-santa-terezinha-do-menino-jesus-s-j-rio-preto-sp/', -20.9005223, -49.3623224, true),
(88151, 'paroquia', 'Basílica Menor de Nossa Senhora Aparecida', 'São José do Rio Preto', 'São José', 'Praça Dom Lafayette Libânio, s/n – Boa Vista São José do Rio Preto-SP – 15.025-110', '15.025-110', '(17) 3231-2050', 'Padre Fábio Aparecido da Silva Dungue Vigário Paroquial – Padre Aparecido Torrente', 'https://arquidiocesesjrp.org.br/basilica-menor-de-nossa-senhora-aparecida-s-j-rio-preto-sp/', -20.8070868, -49.3872512, false),
(88149, 'paroquia', 'Catedral Metropolitana de São José', 'São José do Rio Preto', 'São José', 'Rua Siqueira Campos, nº 3033 – Centro São José do Rio Preto-SP – 15.010-040', '15.010-040', '(17)3234-4879', 'Padre Deusdet Aparecido Zanfolim Vigário Paroquial – Padre José Luis Garcia de Albuquerque Diácono: Diác. João Fernando Crivelin Marques Alves', 'https://arquidiocesesjrp.org.br/catedral-metropolitana-de-sao-jose-s-j-rio-preto-sp/', -20.8106215, -49.3794275, false),
(88132, 'paroquia', 'Paróquia Menino Jesus de Praga', 'São José do Rio Preto', 'São José', 'Rua Teodoro Delmonte, nº 465 – Bairro Vila São Manoel São José do Rio Preto-SP – 15.091-260', '15.091-260', '(17) 3304-6020', 'Padre Cleomar Bessa da Silva Vigário Paroquial – Padre Leonildo Isauro Pierin Diáconos: Aristides Pereira dos Santos Cleber Luiz da Cunha Sant''Anna Marcelo Baruque', 'https://arquidiocesesjrp.org.br/paroquia-menino-jesus-de-praga-s-j-rio-preto-sp/', -20.8315996, -49.4007111, false),
(88114, 'paroquia', 'Paróquia Nossa Senhora do Sagrado Coração', 'São José do Rio Preto', 'São José', 'Rua 15 de novembro, nº 4128 – Vila Redentora São José do Rio Preto-SP – 15.015-110', '15.015-110', '(17) 3232-8177', 'Padre Leonel Brabo Vigários Paroquiais: Padre Jarbas Brandini Dutra Padre João Serafim Teixeira Mendes', 'https://arquidiocesesjrp.org.br/paroquia-nossa-senhora-do-sagrado-coracao-s-j-rio-preto-sp/', -20.8196005, -49.3877484, false),
(92492, 'capela', 'Capela Nossa Senhora Aparecida', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Rua José Fontana, s/n – Jardim Resende Nova Granada-SP – 15-440-000', '', '', 'Padre José Carlos de Siqueira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-nova-granada-sp-3/', -20.5400979, -49.3136201, false),
(92487, 'capela', 'Capela Nossa Senhora Aparecida', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Boa Vista – Nova Granada-SP', '', '', 'Padre José Carlos de Siqueira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-nova-granada-sp-2/', -20.5772809, -49.3435068, false),
(88956, 'capela', 'Capela São Geraldo Majella', 'Bálsamo', 'Beata Assunta Marchetti', 'Rua Júlio Soares, s/n – Vila São Geraldo Bálsamo-SP – 15.140-00', '15.140-00', '', 'Padre Geraldo Fernandes Neto', 'https://arquidiocesesjrp.org.br/capela-sao-geraldo-majella-balsamo-sp/', -20.7358732, -49.5799678, false),
(88954, 'capela', 'Capela São João Batista', 'Bálsamo', 'Beata Assunta Marchetti', 'Rua Julio Mansueto Cavalin, s/n – Jardim Cristina Bálsamo-SP – 15.140-000', '15.140-000', '', 'Padre Geraldo Fernandes Neto', 'https://arquidiocesesjrp.org.br/capela-sao-joao-batista-balsamo-sp/', -20.7393488, -49.5901176, false),
(88948, 'capela', 'Capela Santo Expedito e São Benedito', 'Mirassol', 'Beata Assunta Marchetti', 'Avenida Santos Dumont, nº 4188 – Aeroporto Mirassol-SP – 15.135-160', '15.135-160', '', 'Padre Patrick Márcio de Oliveira', 'https://arquidiocesesjrp.org.br/capela-santo-expedito-e-sao-benedito-mirassol-sp/', -20.8149254, -49.5008549, false),
(88946, 'capela', 'Capela Nossa Senhora de Fátima', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Miguel Sanches, nº 3905 – Beija-Flor Mirassol-SP – 15.137-364', '15.137-364', '', 'Padre Patrick Márcio de Oliveira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-mirassol-sp/', -20.8226285, -49.4904015, false),
(88942, 'capela', 'Capela Nossa Senhora das Graças', 'Mirassol', 'Beata Assunta Marchetti', 'Avenida José Ricci, nº 435 – Mis Parque Mirassol-SP – 15.134-128', '15.134-128', '', 'Padre Tiago Henrique da Silva Medeiros', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-das-gracas-mirassol-sp/', -20.8071132, -49.4784078, false),
(88940, 'capela', 'Capela Nossa Senhora Aparecida', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Maria Terezinha Felipe de Brito, nº 2571 – Celina Dalul Mirassol-SP – 15.102-006', '15.102-006', '', 'Padre Tiago Henrique da Silva Medeiros', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-mirassol-sp/', -20.8046137, -49.5092585, false),
(88936, 'capela', 'Capela Nossa Senhora Aparecida', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Gerson Carlos Cavallin', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-27/', null, null, false),
(88934, 'capela', 'Capela São Judas Tadeu', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Gerson Carlos Cavallin', 'https://arquidiocesesjrp.org.br/capela-sao-judas-tadeu-3/', null, null, false),
(88932, 'capela', 'Capela São Bernardo', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Gerson Carlos Cavallin', 'https://arquidiocesesjrp.org.br/capela-sao-bernardo/', null, null, false),
(88930, 'capela', 'Capela São Sebastião', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Gerson Carlos Cavallin', 'https://arquidiocesesjrp.org.br/capela-sao-sebastiao/', null, null, false),
(88926, 'capela', 'Capela Santa Filomena', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Jeová Bezerra da Silva', 'https://arquidiocesesjrp.org.br/capela-santa-filomena-2/', null, null, false),
(88924, 'capela', 'Capela Santa Terezinha do Menino Jesus e Beata Assunta Marchetti', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Osmar Silva Junior, nº 348 – Residencial Parque das Flores Mirassol-SP – 15.138-626', '15.138-626', '', 'Padre Wagner Pascoal Gonçalves', 'https://arquidiocesesjrp.org.br/capela-santa-terezinha-do-menino-jesus-e-beata-assunta-marchetti-mirassol-sp/', -20.8402773, -49.4892836, false),
(88922, 'capela', 'Capela São Francisco de Assis', 'Mirassol', 'Beata Assunta Marchetti', 'Rua Professor Laurindo Ingrácio, nº 760 – Conj. Hab. Newton Flávio Silva Pinto Gleba B (COHAB III) Mirassol-SP – 15.138-334', '15.138-334', '', 'Padre Wagner Pascoal Gonçalves', 'https://arquidiocesesjrp.org.br/capela-sao-francisco-de-assis-mirassol-sp/', -20.8314272, -49.4924959, false),
(88918, 'capela', 'Capela São Judas Tadeu', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/capela-sao-judas-tadeu-2/', null, null, false),
(88916, 'capela', 'Capela São Vicente de Paulo', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/capela-sao-vicente-de-paulo/', null, null, false),
(88914, 'capela', 'Capela Santa Rita de Cássia', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/capela-santa-rita-de-cassia-2/', null, null, false),
(88912, 'capela', 'Capela Beata Madre Assunta Marchetti', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/capela-beata-madre-assunta-marchetti/', null, null, false),
(88910, 'capela', 'Capela Nossa Senhora Aparecida', 'Mirassol', 'Beata Assunta Marchetti', '', '', '', 'Padre Mario Ustaszwisk', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-26/', null, null, false),
(88906, 'capela', 'Capela São Cristovão', 'Neves Paulista', 'Beata Assunta Marchetti', 'Avenida Rio Branco, nº 195- Bairo Saulo Alves Neves Paulista-SP – 15.120-021', '15.120-021', '', 'Padre José Vinci', 'https://arquidiocesesjrp.org.br/capela-sao-cristovao-neves-paulista-sp/', null, null, false),
(88902, 'capela', 'Capela Nossa Senhora Aparecida', 'Jaci', 'Beata Assunta Marchetti', 'Rua Miguel Oskiano, s/n – Pirajá Jaci-SP – 15.155-000', '15.155-000', '', 'Frei Joel Marcos de Oliveira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-jaci-sp/', null, null, false),
(88900, 'capela', 'Capela Santo Expedito', 'Jaci', 'Beata Assunta Marchetti', 'Avenida Anibal Escócio Carvalho, s/n – Emanuela Jaci-SP – 15.155-000', '15.155-000', '', 'Frei Joel Marcos de Oliveira', 'https://arquidiocesesjrp.org.br/capela-santo-expedito-jaci-sp/', null, null, false),
(88896, 'capela', 'Capela Santo Antônio', 'Nipoã', 'Monsenhor Ângelo Angioni', 'Nova Brasília Nipoã-SP – 15.240-000', '15.240-000', '', 'Padre Edvando Marcos Barufe', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-nipoa-sp/', -20.9300672, -49.833976, false),
(88894, 'capela', 'Capela Santos Reis', 'Nipoã', 'Monsenhor Ângelo Angioni', 'Avenida Felipe Jorge, nº 190 – Centro Nipoã-SP – 15.240-000', '15.240-000', '', 'Padre Edvando Marcos Barufe', 'https://arquidiocesesjrp.org.br/capela-santos-reis-nipoa-sp/', -20.9111119, -49.7851788, false),
(88890, 'capela', 'Capela Santo Antônio', 'Poloni', 'Beata Assunta Marchetti', '', '', '', 'Padre Marcos Antônio Figueira da Silva', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-10/', null, null, false),
(88888, 'capela', 'Capela Nossa Senhora do Perpétuo Socorro e Reis Magos', 'Poloni', 'Beata Assunta Marchetti', '', '', '', 'Padre Marcos Antônio Figueira da Silva', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-perpetuo-socorro-e-reis-magos/', null, null, false),
(88886, 'capela', 'Capela São José', 'Poloni', 'Beata Assunta Marchetti', 'Rua', '', '', 'Padre Marivaldo Antônio Dugnani Bezerra Júnior', 'https://arquidiocesesjrp.org.br/capela-sao-jose-poloni-sp/', -20.7796029, -49.815948, false),
(88882, 'capela', 'Capela Dom Bosco', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-dom-bosco/', null, null, false),
(88880, 'capela', 'Capela Santo Antônio', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-9/', null, null, false),
(88878, 'capela', 'Capela Nossa Senhora Aparecida', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-25/', null, null, false),
(88876, 'capela', 'Capela Santa Bárbara', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-santa-barbara/', null, null, false),
(88874, 'capela', 'Capela Nossa Senhora das Dores', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-das-dores/', null, null, false),
(88872, 'capela', 'Capela São José', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Aparecido Domingos Barcellos de Paula', 'https://arquidiocesesjrp.org.br/capela-sao-jose-8/', null, null, false),
(88868, 'capela', 'Capela São João Batista', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-sao-joao-batista-3/', null, null, false),
(88865, 'capela', 'Capela Nossa Senhora de Fátima', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-5/', null, null, false),
(88863, 'capela', 'Capela Sagrado Coração de Jesus', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-sagrado-coracao-de-jesus-2/', null, null, false),
(88861, 'capela', 'Capela Nossa Senhora das Graças', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-das-gracas/', null, null, false),
(88859, 'capela', 'Capela Santos Reis', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-santos-reis-2/', null, null, false),
(88857, 'capela', 'Capela Nossa Senhora Aparecida', 'Monte Aprazível', 'Beata Assunta Marchetti', '', '', '', 'Padre Vanderlei Moncegatti', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-24/', null, null, false),
(88851, 'capela', 'Capela Santa Luzia', 'Neves Paulista', 'Beata Assunta Marchetti', 'Rua Monte Aprazível, s/n – Distrito de Miraluz Neves Paulista-SP – 15.120-021', '15.120-021', '', 'Padre José Vinci', 'https://arquidiocesesjrp.org.br/capela-santa-luzia-neves-paulista-sp/', -20.9420161, -49.6892969, false),
(88849, 'capela', 'Capela Nossa Senhora do Carmo', 'Neves Paulista', 'Beata Assunta Marchetti', 'Rua Mirassol s/n – Distrito Barra Dourada Neves Paulista-SP – 15.120-021', '15.120-021', '', 'Padre José Vinci', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-carmo-neves-paulista-sp/', -20.8102887, -49.6179167, false),
(88845, 'capela', 'Capela Nossa Senhora Aparecida', 'Mirassolândia', 'Santo Antônio de Pádua', 'Rua 9, s/n – Nova Macaúbas Mirassolândia-SP – 15.145-000', '15.145-000', '', 'Padre Evandro Luis Landri', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-mirassolandia-sp/', -20.5725032, -49.4697464, false),
(88841, 'capela', 'Capela São José', 'Orindiúva', 'Senhor Bom Jesus dos Castores', 'Rua Pedro Paulo Alves Ferreira, nº 1 – São José Orindiúva-SP – 15.482-114', '15.482-114', '', 'Padre Rafael Prudêncio', 'https://arquidiocesesjrp.org.br/capela-sao-jose-orindiuva-sp/', -20.1881115, -49.3543464, false),
(88836, 'capela', 'Capela Santa Inês', 'Ipiguá', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Thiago Fernades Batista', 'https://arquidiocesesjrp.org.br/capela-santa-ines-ipigua/', null, null, false),
(88834, 'capela', 'Capela Nossa Senhora Aparecida', 'Ipiguá', 'Santo Antônio de Pádua', '', '', '', 'Padre Thiago Fernades Batista', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-ipigua-2/', null, null, false),
(88828, 'capela', 'Capela Nossa Senhora Aparecida', 'Altair', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Nilson de Paula Resende', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-altair/', null, null, false),
(88823, 'capela', 'Capela Senhor Bom Jesus', 'Palestina', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Rivaldo Celson Alves', 'https://arquidiocesesjrp.org.br/capela-senhor-bom-jesus-palestina/', null, null, false),
(88821, 'capela', 'Capela Santa Filomena', 'Palestina', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Rivaldo Celson Alves', 'https://arquidiocesesjrp.org.br/capela-santa-filomena-palestina/', null, null, false),
(88819, 'capela', 'Capela Santo Antônio', 'Palestina', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Rivaldo Celson Alves', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-palestina/', null, null, false),
(88817, 'capela', 'Capela Nossa Senhora Aparecida', 'Palestina', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Rivaldo Celson Alves', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-palestina/', null, null, false),
(88812, 'capela', 'Capela São Francisco de Assis', 'Onda Verde', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/capela-sao-francisco-de-assis-ondaverde/', null, null, false),
(88809, 'capela', 'Capela Santuário Senhor Bom Jesus dos Castores', 'Onda Verde', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/capela-santuario-senhor-bom-jesus-dos-castores-ondaverde/', null, null, false),
(88807, 'capela', 'Capela Santa Rosa de Lima', 'Onda Verde', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/capela-santa-rosa-de-lima-ondaverde/', null, null, false),
(88805, 'capela', 'Capela Nossa Senhora Aparecida', 'Onda Verde', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-ondaverde/', null, null, false),
(88803, 'capela', 'Capela Santo Antônio', 'Onda Verde', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre José Eduardo Andreazzi Vitoreti', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-ondaverde/', null, null, false),
(88798, 'capela', 'Capela Nossa Senhora Aparecida', 'Icém', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Nilson de Paula Resende', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-icem-2/', null, null, false),
(88796, 'capela', 'Capela Nossa Senhora Aparecida', 'Icém', 'Senhor Bom Jesus dos Castores', '', '', '', 'Padre Nilson de Paula Resende', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-icem/', null, null, false),
(88791, 'capela', 'Capela Nossa Senhora Aparecida', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Rua José Batista das Neves – Praça Cláudio Arroyo Distrito de Onda Branca – Nova Granada-SP', '', '', 'Padre José Carlos de Siqueira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-nova-granada-sp/', -20.4620848, -49.3834332, false),
(88789, 'capela', 'Capela São João Batista', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Rua Tiradentes, s/n – Distrito Mangaratu Nova Granada-SP – 15.440-000', '15.440-000', '', 'Padre José Carlos de Siqueira', 'https://arquidiocesesjrp.org.br/capela-sao-joao-batista-nova-granada-sp/', -20.4327444, -49.332519, false),
(88787, 'capela', 'Capela São José', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Rua Rio Branco – Distrito de Ingás Nova Granada-SP – 15.440-000', '15.440-000', '', 'Padre José Carlos de Siqueira', 'https://arquidiocesesjrp.org.br/capela-sao-jose-nova-granada-sp/', -20.4085297, -49.3352185, false),
(88776, 'capela', 'Capela Nossa Senhora de Lourdes', 'Nova Granada', 'Senhor Bom Jesus dos Castores', 'Avenida Brasil, nº 1273 – Bandeiantes Nova Granada-SP – 15.440-000', '15.440-000', '', 'Padre José Carlos Siqueira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-lourdes-nova-granada-sp/', -20.5397874, -49.3237157, false),
(88767, 'capela', 'Capela Santo André', 'Ubarana', 'Monsenhor Ângelo Angioni', 'Improjim Ubarana-SP', '', '', 'Padre Rubens Carlos Severino Sobrinho', 'https://arquidiocesesjrp.org.br/capela-santo-andre-ubarana/', -21.1637674, -49.7167796, true),
(88756, 'capela', 'Capela São Peregrino', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Mauro Ziat Pereira', 'https://arquidiocesesjrp.org.br/capela-sao-peregrino-josebonifacio/', null, null, false),
(88754, 'capela', 'Capela Nossa Senhora do Perpétuo Socorro', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Mauro Ziat Pereira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-perpetuo-socorro-josebonifacio/', null, null, false),
(88752, 'capela', 'Capela Nossa Senhora Aparecida', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Mauro Ziat Pereira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-josebonifacio-4/', null, null, false),
(88750, 'capela', 'Capela Nossa Senhora de Fátima', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Mauro Ziat Pereira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-josebonifacio/', null, null, false),
(88740, 'capela', 'Capela Santa Luzia', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Rua Mário Arruda, s/n – Povoado de Santa Luzia José Bonifácio-SP – 15.204-764', '15.204-764', '', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/capela-santa-luzia-jose-bonifacio-sp/', -21.1312666, -49.7899389, false),
(88736, 'capela', 'Capela Nossa Senhora do Rosário', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Sander Marcos de Freitas Vieira', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-rosario-josebonifacio/', null, null, false),
(88734, 'capela', 'Capela São Vicente de Paulo', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Avenida Francisco Joaquim Gonçalves, nº 182 – Jardim José de Almeida José Bonifácio-SP – 15.200-102', '15.200-102', '', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/capela-sao-vicente-de-paulo-jose-bonifacio-sp/', -21.0595963, -49.6914399, false),
(88732, 'capela', 'Capela São Valentim', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Avenida da Saudade, s/n – Vila da Saudade José Bonifácio-SP – 15.204-096', '15.204-096', '', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/capela-sao-valentim-jose-bonifacio-sp/', -21.0468194, -49.6928268, false),
(88730, 'capela', 'Capela Nossa Senhora Aparecida', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Avenida José Salin, nº 252-372 – Santa Maria José Bonifácio-SP – 15.204-764', '15.204-764', '', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-jose-bonifacio-sp/', -21.0461169, -49.6977841, true),
(88728, 'capela', 'Capela Santa Terezinha Meino Jesus', 'José Bonifácio', 'Monsenhor Ângelo Angioni', 'Avenida Rui Barbosa, nº 1089 – Santa Teresinha José Bonifácio-SP 15.200-102', '15.200-102', '', 'Padre Sander Marcos de Freitas Vieira, imcim Vigário Paroquial – Padre José Antonio de Castilho, imcim', 'https://arquidiocesesjrp.org.br/capela-santa-terezinha-meino-jesus-jose-bonifacio-sp/', -21.0517191, -49.6863614, false),
(88723, 'capela', 'Capela Santa Rita', 'José Bonifácio', 'Monsenhor Ângelo Angioni', '', '', '', 'Padre Handerson Ribeiro de Almeida', 'https://arquidiocesesjrp.org.br/capela-santa-rita-josebonifacio/', null, null, false),
(88649, 'capela', 'Capela São Judas Tadeu', 'Mendonça', 'Monsenhor Ângelo Angioni', 'Rua Santos Dumont, nº 74 – Santa Helena Mendonça-SP – 15.221-037', '15.221-037', '', 'Padre Mateus Benvenido Alves Esteves Vigário Paroquial – Padre Bruno Cardoso Lopes Diácono – Diác. Odecir Fiaschi', 'https://arquidiocesesjrp.org.br/capela-sao-judas-tadeu-mendonca-sp/', -21.1838387, -49.580694, false),
(88642, 'capela', 'Capela Santo Antônio', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-potirendaba-2/', null, null, false),
(88640, 'capela', 'Capela São José', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-sao-jose-potirendaba/', null, null, false),
(88637, 'capela', 'Capela Nossa Senhora Aparecida', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-potirendaba-4/', null, null, false),
(88634, 'capela', 'Capela São João Batista', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-sao-joao-batista-potirendaba/', null, null, false),
(88632, 'capela', 'Capela São Luiz Gonzaga', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-sao-luiz-gonzaga-potirendaba/', null, null, false),
(88630, 'capela', 'Capela Nossa Senhora Aparecida', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-potirendaba-3/', null, null, false),
(88628, 'capela', 'Capela Nossa Senhora Aparecida', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-potirendaba-2/', null, null, false),
(88626, 'capela', 'Capela São José Operário', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-sao-jose-operario-potirendaba/', null, null, false),
(88624, 'capela', 'Capela Santo Antônio', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-potirendaba/', null, null, false),
(88622, 'capela', 'Capela Nossa Senhora do Rosário', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-rosario-potirendaba/', null, null, false),
(88619, 'capela', 'Capela Nossa Senhora Aparecida', 'Potirendaba', 'Nossa Senhora Aparecida', '', '', '', 'Padre Sidney Roberto Martins', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-potirendaba/', null, null, false),
(88615, 'capela', 'Capela Nossa Senhora do Perpétuo Socorro', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Monte Carlo Guapiaçu-SP – 15.110-000', '15.110-000', '', 'Padre Marcos Antônio Mocci', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-perpetuo-socorro-guapiacu-sp/', -20.7851391, -49.2748185, false),
(88613, 'capela', 'Capela São Tarcísio', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Monte Castelo Guapiaçu-SP – 15.110-000', '15.110-000', '', 'Padre Marcos Antônio Mocci', 'https://arquidiocesesjrp.org.br/capela-sao-tarcisio-guapiacu-sp/', null, null, false),
(88609, 'capela', 'Capela São João Batista', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Boiadeira Guapiaçu-SP – 15.110-000', '15.110-000', '', 'Padre Marcos Antônio Mocci', 'https://arquidiocesesjrp.org.br/capela-sao-joao-batista-guapiacu-sp/', null, null, false),
(88603, 'capela', 'Capela São José', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Rua das Orquídeas, nº 36 – Jardim São José Guapiaçu-SP – 15.110-000', '15.110-000', '', 'Padre Marcos Antônio Mocci', 'https://arquidiocesesjrp.org.br/capela-sao-jose-guapiacu-sp/', -20.7915173, -49.2293335, false),
(88601, 'capela', 'Capela São Marcos', 'Guapiaçu', 'Nossa Senhora Aparecida', 'Rua Antônio Domingos Rodrigues Aguilera, nº 258 Guapiaçu-SP – 15.110-000', '15.110-000', '', 'Padre Marcos Antônio Mocci', 'https://arquidiocesesjrp.org.br/capela-sao-marcos-guapiacu-sp/', -20.8069874, -49.2299904, false),
(88595, 'capela', 'Capela Nossa Senhora do Perpértuo Socorro', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Estrada Leonildo Barufi, nº 1961 – Jardim Mônaco Bady Bassitt-SP – 15.115-520', '15.115-520', '', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-perpertuo-socorro-bady-bassitt-sp/', -20.9171699, -49.4734848, true),
(88593, 'capela', 'Capela Santos Reis', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Borá Bady Bassitt-SP – 15.115-520', '15.115-520', '', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/capela-santos-reis-bady-bassitt-sp/', -21.0080023, -49.4571636, false),
(88591, 'capela', 'Capela Nossa Senhora de Fátima', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Estrada Vicinal Bady Bassitt / Nova Aliança Bady Bassitt-SP – 15.115-520', '15.115-520', '', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-bady-bassitt-sp/', null, null, false),
(88587, 'capela', 'Capela Sagrado Coração de Jesus e Maria', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Rua Sebastião Nardim, s/n – Colina Sul Bady Bassitt-SP – 15.115-308', '15.115-308', '', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/capela-sagrado-coracao-de-jesus-e-maria-badybassitt/', -20.921868, -49.4569788, false),
(88585, 'capela', 'Capela Nossa Senhora Aparecida', 'Bady Bassitt', 'Nossa Senhora Aparecida', 'Avenida Manoel de Freitas Assunção Filho, s/n – Nova Bady Bady Bassitt-SP – 15.115-234', '15.115-234', '', 'Padre Alexandre José Marques de Andrade Vigário Paroquial: Padre Miguel Luiz Hussar Manfioli Junior', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-bady-bassitt-sp/', -20.9662111, -49.4834792, true),
(88574, 'capela', 'Capela Santa Isabel', 'Uchôa', 'Nossa Senhora Aparecida', 'Rua Benjamim Constant, nº 824 – Santa Isabel Uchoa-SP – 15.890-000', '15.890-000', '', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/capela-santa-isabel-uchoa-sp/', -20.9533335, -49.1759736, true),
(88572, 'capela', 'Capela São Miguel Arcanjo', 'Uchôa', 'Nossa Senhora Aparecida', 'Rua João Lipari, nº 180 – São Miguel Uchoa-SP – 15.890-000', '15.890-000', '', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/capela-sao-miguel-arcanjo-uchoa-sp/', -20.9463186, -49.1715851, false),
(88570, 'capela', 'Capela Santa Luzia', 'Uchôa', 'Nossa Senhora Aparecida', 'Avenida Pedro de Toledo, nº 1370 – Jardim Morumbi Uchoa-SP – 15.890-000', '15.890-000', '', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/capela-santa-luzia-uchoa-sp/', -20.9625634, -49.1766401, false),
(88568, 'capela', 'Capela Nossa Senhora Aparecida', 'Uchôa', 'Nossa Senhora Aparecida', 'Rua Augustin Carnevalli, nº 509 – Jardim Tropical Uchoa-SP – 15.890-000', '15.890-000', '', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-uchoa-sp/', -20.9591545, -49.1714655, false),
(88566, 'capela', 'Capela Santo Expedito', 'Uchôa', 'Nossa Senhora Aparecida', 'Rua Sebastião Ruvina, nº 130 – Sahra Vida Uchoa-SP – 15.890-000', '15.890-000', '', 'Padre Murilo Gomes da Silva', 'https://arquidiocesesjrp.org.br/capela-santo-expedito-uchoa-sp/', -20.9609164, -49.181432, false),
(88554, 'capela', 'Capela Frei Galvão e Santa Luzia', 'Cedral', 'Nossa Senhora Aparecida', 'Rua Aparecida Batista Marques Pavan, nº 83 – Estância Botoluzzo Cedral-SP – 15.895-000', '15.895-000', '', 'Padre Luiz Rogério Morelli', 'https://arquidiocesesjrp.org.br/capela-frei-galvao-e-santa-luzia-cedral-sp/', null, null, false),
(88551, 'capela', 'Capela Santo Expedito', 'Cedral', 'Nossa Senhora Aparecida', 'Rua Arthur Marinelli, s/n – Jardim Galante Cedral-SP – 15.895-000', '15.895-000', '', 'Padre Luiz Rogério Morelli', 'https://arquidiocesesjrp.org.br/capela-santo-expedito-cedral-sp/', -20.9145339, -49.2663778, false),
(88481, 'capela', 'Capela Santo Antônio', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Perobas Jaci-SP – 15.157-899', '15.157-899', '', 'Padre Carlos Eduardo Pereira Nascimento', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-nova-alianca-sp/', null, null, false),
(88458, 'capela', 'Capela Santo Expedito e Santa Isabel de Portugal', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Agrovila Nova Aliança-SP – 15.210-000', '15.210-000', '', 'Padre Carlos Eduardo Pereira Nascimento', 'https://arquidiocesesjrp.org.br/capela-santo-expedito-e-santa-isabel-de-portugal-nova-alianca-sp/', null, null, false),
(88454, 'capela', 'Capela Santo Antônio', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Monte Belo Nova Aliança-SP – 15.210-000', '15.210-000', '', 'Padre Carlos Eduardo Pereira Nascimento', 'https://arquidiocesesjrp.org.br/capela-santo-antonio-capela-santo-antonio-nova-alianca-sp/', null, null, false),
(88452, 'capela', 'Capela Nossa Senhora Aparecida', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Nova Itapirema Nova Aliança-SP – 15.210-000', '15.210-000', '', 'Padre Carlos Eduardo Pereira Nascimento', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-nova-alianca-sp/', -21.0768322, -49.54365, false),
(88448, 'capela', 'Capela São Cristóvão e São Francisco', 'Nova Aliança', 'Nossa Senhora Aparecida', 'Rua Antônio Francisco Oliveira Filho, s/n – São Francisco Nova Aliança-SP – 15.210-00', '15.210-00', '', 'Padre Carlos Eduardo Pereira Nascimento', 'https://arquidiocesesjrp.org.br/capela-sao-cristovao-e-sao-francisco-nova-alianca-sp/', -21.0165577, -49.5101871, false),
(88433, 'capela', 'Capela Santa Clara', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Roldão Zampieri, nº 605 – Higienópolis São José do Rio Preto-SP – 15.085-460', '15.085-460', '', 'Padre Luciano Lídio da Silva', 'https://arquidiocesesjrp.org.br/capela-santa-clara-sjriopreto-2/', -20.8354256, -49.3870253, false),
(88426, 'capela', 'Capela Santa Inês', 'São José do Rio Preto', 'São Judas Tadeu', '', '', '', 'Frei Júlio Fabiano Rodrigues, OSA', 'https://arquidiocesesjrp.org.br/capela-santa-ines-sjriopreto/', null, null, false),
(88423, 'capela', 'Capela Nossa Senhora do Carmo', 'São José do Rio Preto', 'São Judas Tadeu', '', '', '', 'Frei Júlio Fabiano Rodrigues, OSA', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-carmo-sjriopreto/', null, null, false),
(88410, 'capela', 'Capela Nossa Senhora de Guadalupe', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua Monteiro Lobato, nº 1100 – Pq. Res. Romano Calil São José do Rio Preto-SP – 15.076-080', '15.076-080', '', 'Padre Amauri Bazotti', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-guadalupe-s-j-rio-preto-sp/', -20.8295322, -49.3578861, false),
(88407, 'capela', 'Capela Sagrado Coração de Jesus', 'São José do Rio Preto', 'São Judas Tadeu', 'Rua José Câmara, nº 180 – Conj. Hab. Guiomar Assad Calil (CAIC) São José do Rio Preto-SP – 15.076-080', '15.076-080', '', 'Padre Amauri Bazotti', 'https://arquidiocesesjrp.org.br/capela-sagrado-coracao-de-jesus-s-j-rio-preto-sp/', -20.7816102, -49.4096339, false),
(88401, 'capela', 'Capela São Lucas', 'São José do Rio Preto', 'São Judas Tadeu', '', '', '', 'Padre Marcos Vinicius Cavallini', 'https://arquidiocesesjrp.org.br/capela-sao-lucas-sjriopreto-2/', null, null, false),
(88393, 'capela', 'Capela Nossa Senhora da Divina Providência', 'São José do Rio Preto', 'São Judas Tadeu', '', '', '', 'Padre Alexandre Ferreira dos Santos', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-da-divina-providencia-sjriopreto/', null, null, false),
(88388, 'capela', 'Capela Nossa Senhora do Desterro e São Brás', 'São José do Rio Preto', 'São Judas Tadeu', '', '', '', 'Padre Alexandre Ferreira dos Santos', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-do-desterro-e-sao-bras-sjriopreto/', null, null, false),
(88383, 'capela', 'Capela São Pedro Pio', 'Engenheiro Schmitt', 'Nossa Senhora do Carmo', '', '', '', 'Frei Emanuel', 'https://arquidiocesesjrp.org.br/capela-sao-pedro-pio-engenheiroschmitt/', null, null, false),
(88381, 'capela', 'Capela São José', 'Engenheiro Schmitt', 'Nossa Senhora do Carmo', 'Alameda das Hortênsias, nº 34 – Engenheiro Schmitt São José do Rio Preto-SP – 15.082-385', '15.082-385', '', 'Padre Aledrandre José Marques de Andrade', 'https://arquidiocesesjrp.org.br/capela-sao-jose-engenheiro-schmitt-sjrp-spcapela-sao-jose-engenheiro-schmitt-sjrp-sp/', -20.8847856, -49.3239208, false),
(88379, 'capela', 'Capela Santa Catarina de Alexandria', 'Engenheiro Schmitt', 'Nossa Senhora do Carmo', '', '', '', 'Frei Emanuel', 'https://arquidiocesesjrp.org.br/capela-santa-catarina-de-alexandria-engenheiroschmitt/', null, null, false),
(88376, 'capela', 'Capela Nossa Senhora de Fátima', 'Engenheiro Schmitt', 'Nossa Senhora do Carmo', '', '', '', 'Frei Emanuel', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-engenheiroschmitt/', null, null, false),
(88370, 'capela', 'Capela São Miguel Arcanjo', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre Andrés González Mejia', 'https://arquidiocesesjrp.org.br/capela-sao-miguel-arcanjo-2-talhados/', null, null, false),
(88368, 'capela', 'Capela São José', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre Andrés González Mejia', 'https://arquidiocesesjrp.org.br/capela-sao-jose-2-talhados/', null, null, false),
(88366, 'capela', 'Capela Santa Isabel da Hungria e São Francisco', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre Andrés González Mejia', 'https://arquidiocesesjrp.org.br/capela-santa-isabel-da-hungria-e-sao-francisco-talhados/', null, null, false),
(88364, 'capela', 'Capela São Judas e Santos Reis', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre Andrés González Mejia', 'https://arquidiocesesjrp.org.br/capela-sao-judas-e-santos-reis-talhados/', null, null, false),
(88357, 'capela', 'Capela Nossa Senhora da Glória', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua José Benedito Falkoni, nº 195 – Maria Serantes São José do Rio Preto-SP – 15.054-684', '15.054-684', '', 'Padre João Carlos dos Santos', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-da-gloria-s-j-rio-preto-sp/', -20.7597787, -49.3227626, false),
(88352, 'capela', 'Capela Cristo Sacerdote', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Totonho de Melo, nº 10 – Morada Campestre São José do Rio Preto-SP – 15.062-018', '15.062-018', '', 'Padre Alessandro Lopes', 'https://arquidiocesesjrp.org.br/capela-cristo-sacerdote-s-j-rio-preto-sp/', -20.8350253, -49.3279301, false),
(88346, 'capela', 'Capela São Miguel Arcanjo', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Alfredo Cunha, nº 254 – Conj. Habitacional São José Rio Preto São José do Rio Preto-SP – 15.052-170', '15.052-170', '', 'Padre Durvano Aparecido Dourado Porto', 'https://arquidiocesesjrp.org.br/capela-sao-miguel-arcanjo-s-j-rio-preto-sp/', null, null, false),
(88337, 'capela', 'Capela Santa Rita de Cássia', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre José Mendes de Carvalho Júnior', 'https://arquidiocesesjrp.org.br/capela-santa-rita-de-cassia-sjriopreto/', null, null, false),
(88334, 'capela', 'Capela Santa Paulina', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Itanhaém, nº 183 – Vila Anchieta São José do Rio Preto-SP – 15.050-340', '15.050-340', '', 'Padre José Mendes de Carvalho Júnior', 'https://arquidiocesesjrp.org.br/capela-santa-paulina-s-j-rio-preto-sp/', -20.7798728, -49.3738763, false),
(88328, 'capela', 'Capela Nossa Senhora de Fátima e Pastorinhos', 'São José do Rio Preto', 'Nossa Senhora do Carmo', '', '', '', 'Padre Ernesto Pedro de Oliveira Rosa', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-fatima-e-pastorinhos-sjriopreto/', null, null, false),
(88320, 'capela', 'Capela Santa Brígida e Santo Antônio', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Estrada 2, nº 120 – Estância Santo Antônio São José do Rio Preto-SP – 15.052-778', '15.052-778', '', 'Padre Antônio Jorge do Amor Divino Diácono – Diác. Carlos Alberto de Oliveira', 'https://arquidiocesesjrp.org.br/capela-santa-brigida-e-santo-antonio-s-j-rio-preto-sp/', -20.740485, -49.3401551, false),
(88318, 'capela', 'Capela São Carlos Borromeu', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Estrada Boiadeira de Acesso, nº 275 – Estância São Carlos São José do Rio Preto-SP – 15.053-860', '15.053-860', '', 'Padre Antônio Jorge do Amor Divino Diácono – Diác. Carlos Alberto de Oliveira', 'https://arquidiocesesjrp.org.br/capela-sao-carlos-borromeu-s-j-rio-preto-sp/', -20.7063444, -49.3484724, true),
(88316, 'capela', 'Capela Imaculado Coração de Maria', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Estrada Um, nº 130 – Estância Verão São José do Rio Preto-SP – 15.052-894', '15.052-894', '', 'Padre Antônio Jorge do Amor Divino Diácono – Diác. Carlos Alberto de Oliveira', 'https://arquidiocesesjrp.org.br/capela-imaculado-coracao-de-maria-s-j-rio-preto-sp/', -20.8507121, -49.3156146, false),
(88314, 'capela', 'Capela São Francisco de Assis', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Estrada Municipal Pr. José Perozin, nº 355 – Jardim Felicidade São José do Rio Preto-SP – 15.056-015', '15.056-015', '', 'Padre Durvano Aparecido Dourado Porto', 'https://arquidiocesesjrp.org.br/capela-sao-francisco-de-assis-s-j-rio-preto-sp/', -20.7567746, -49.3568452, true),
(88312, 'capela', 'Capela Santa Clara', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Estrada L, nº 44 – Estância Santa Clara São José do Rio Preto-SP – 15.051-673', '15.051-673', '', 'Padre Antônio Jorge do Amor Divino Diácono – Diác. Carlos Alberto de Oliveira', 'https://arquidiocesesjrp.org.br/capela-santa-clara-s-j-rio-preto-sp/', -20.8195098, -49.3265199, false),
(88310, 'capela', 'Capela Santa Paulina', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua 5, nº 425 – Lote 24 – Quadra B – Estância Primavera São José do Rio Preto-SP – 15.052-459', '15.052-459', '', 'Padre Antônio Jorge do Amor Divino', 'https://arquidiocesesjrp.org.br/capela-santa-paulina-s-j-rio-preto-sp-2/', -20.766566, -49.3844625, false),
(88306, 'capela', 'Capela Santa Dulce dos Pobres', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Avenida Esmeraldo Carolino, nº 1486 – Parque Residencial Solidariedade São José do Rio Preto-SP – 15.051-656', '15.051-656', '', 'Padre Paulo Henrique de Castro', 'https://arquidiocesesjrp.org.br/capela-santa-dulce-dos-pobres-s-j-rio-preto-sp/', null, null, false),
(88304, 'capela', 'Capela Nossa Senhora dos Pobres', 'São José do Rio Preto', 'Nossa Senhora do Carmo', 'Rua Manoel Caparroz Lopes, nº 785 – Jardim Caparroz São José do Rio Preto-SP – 15.050-410', '15.050-410', '(17) 3215-6825', 'Padre Paulo Henrique de Castro', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-dos-pobres-s-j-rio-preto-sp/', null, null, false),
(88227, 'capela', 'Capela São Paulo', 'São José do Rio Preto', 'Sagrado Coração de Jesus', '', '', '', 'Padre Pedro Henrique Sant''Ana Machado', 'https://arquidiocesesjrp.org.br/capela-sao-paulo-sjriopreto/', null, null, false),
(88225, 'capela', 'Capela Nossa Senhora Aparecida', 'São José do Rio Preto', 'Santo Antônio de Pádua', '', '', '', 'Padre Pedro Henrique Sant''Ana Machado', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-aparecida-sjriopreto/', null, null, false),
(88223, 'capela', 'Capela Nossa Senhora da Esperança', 'São José do Rio Preto', 'Santo Antônio de Pádua', '', '', '', 'Padre Pedro Henrique Sant''Ana Machado', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-da-esperanca-sjriopreto/', null, null, false),
(88221, 'capela', 'Capela Sagrada Família', 'São José do Rio Preto', 'Santo Antônio de Pádua', '', '', '', 'Padre Pedro Henrique Sant''Ana Machado', 'https://arquidiocesesjrp.org.br/capela-sagrada-familia-sjriopreto/', null, null, false),
(88217, 'capela', 'Capela Frei Galvão', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Lourenço Martini, nº 351 – Jardim Marajó São José do Rio Preto-SP – 15.946-260', '15.946-260', '', '', 'https://arquidiocesesjrp.org.br/capela-frei-galvao-capela-frei-galvao-s-j-rio-preto-sp/', -20.774723, -49.3846196, false),
(88215, 'capela', 'Capela São Lucas', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Alberto Bechara Hage, nº 103 – Jardim Simões São José do Rio Preto-SP – 15.046-500', '15.046-500', '', '', 'https://arquidiocesesjrp.org.br/capela-sao-lucas-s-j-rio-preto-sp/', -20.7679613, -49.3831007, false),
(88211, 'capela', 'Capela Nossa Senhora de Lourdes', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rodovia Décio Custódio da Silva – SP 427 – Km 14 São José do Rio Preto-SP', '', '', 'Padre Rafael Dalben Ferrarez', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-lourdes-s-j-rio-preto-sp/', -20.8125851, -49.3804212, true),
(88209, 'capela', 'Capela Nossa Senhora de Guadalupe', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Sonia Maria Sales Bispo, nº 361 – Conj. Hab. Duas Vendas São José do Rio Preto-SP – 15.046-437', '15.046-437', '', 'Padre Rafael Dalben Ferrarez', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-guadalupe-s-j-rio-preto-sp3/', -20.7616553, -49.3813003, false),
(88207, 'capela', 'Capela Nossa Senhora dos Remédios', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Avenida Augusto Bufulin, nº 790 – Jardim Nunes São José do Rio Preto-SP – 15.046-800', '15.046-800', '', 'Padre Rafael Dalben Ferrarez', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-dos-remedios-s-j-rio-preto-sp/', null, null, false),
(88203, 'capela', 'Capela São José', 'São José do Rio Preto', 'Santo Antônio de Pádua', 'Rua Onofre Nery Barbosa, nº 184 – Jardim Califórnia São José do Rio Preto-SP – 15.047-314', '15.047-314', '', 'Padre Júlio César Sanches Lázaro', 'https://arquidiocesesjrp.org.br/capela-sao-jose-s-j-rio-preto-sp/', -20.776754, -49.4005122, false),
(88198, 'capela', 'Capela Santa Maria Goretti', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Cervantes Arantes, nº 605 – Jardim Vale do Sol São José do Rio Preto-SP – 15.045-160', '15.045-160', '', 'Padre Francisco Aparecido Rodrigues', 'https://arquidiocesesjrp.org.br/capela-santa-maria-goretti-s-j-rio-preto-sp/', -20.7837161, -49.3865791, false),
(88194, 'capela', 'Capela Nossa Senhora da Anunciação', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Av. Antônio Antunes Júnior, nº 3909 – Residencial Ana Célia São José do Rio Preto-SP – 15.044-215', '15.044-215', '', 'Padre Francisco Aparecido Rodrigues', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-da-anunciacao-s-j-rio-preto-sp/', -20.7810837, -49.4053494, false),
(88188, 'capela', 'Capela São Bento', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Laila Thomaz, nº 2359 – Jardim Gisete São José do Rio Preto-SP – 15.941-559', '15.941-559', '', 'Padre Edvaldo Rosário Calazans', 'https://arquidiocesesjrp.org.br/capela-sao-bento-s-j-rio-preto-sp/', -20.7872478, -49.4218832, false),
(88186, 'capela', 'Capela Nossa Senhora Desatadora dos Nós', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Batalha dos Guararapes, nº 220 – Solo Sagrado São José do Rio Preto-SP – 15.044-640', '15.044-640', '', 'Padre Edvaldo Rosário Calazans', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-desatadora-dos-nos-s-j-rio-preto-sp/', -20.7809435, -49.4079304, true),
(88181, 'capela', 'Capela Divino Pai Eterno', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Candido Rosa, nº 311 – Macedo Telles São José do Rio Preto-SP – 15.040-515', '15.040-515', '', '', 'https://arquidiocesesjrp.org.br/capela-divino-pai-eterno-s-j-rio-preto-sp/', -20.8019096, -49.4205966, false),
(88179, 'capela', 'Capela São Jorge', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Hugh Hammond Beneti, nº 2395 – Vila São Jorge São José do Rio Preto-SP – 15.040-515', '15.040-515', '', '', 'https://arquidiocesesjrp.org.br/capela-sao-jorge-s-j-rio-preto-sp/', -20.7954869, -49.4063619, false),
(88175, 'capela', 'Capela São Paulo Apóstolo', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Avenida Comendador Arnaldo Luiz Martinelli, nº 465 – Res. Nato Vetorasso São José do Rio Preto-SP – 15.042-100', '15.042-100', '', 'Padre Cândido Fernandes Perez', 'https://arquidiocesesjrp.org.br/capela-sao-paulo-apostolo-s-j-rio-preto-sp/', -20.7940485, -49.4353825, false),
(88171, 'capela', 'Capela Nossa Senhora de Guadalupe', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Avenida José Piedade, nº 2350 – Res. Jardim Antonieta São José do Rio Preto-SP – 15.042-002', '15.042-002', '', 'Padre Cândido Fernandes Perez', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-de-guadalupe-s-j-rio-preto-sp-2/', -20.8018676, -49.4329973, false),
(88167, 'capela', 'Capela Nossa Senhora da Penha e Santos Reis', 'São José do Rio Preto', 'Sagrado Coração de Jesus', 'Rua Concheta de Barros Serra, nº 2723 – Jardim Los Angeles São José do Rio Preto-SP – 15.043-195', '15.043-195', '', 'Padre Natalício Nascimento dos Santos', 'https://arquidiocesesjrp.org.br/capela-nossa-senhora-da-penha-e-santos-reis-s-j-rio-preto-sp/', -20.7926573, -49.3964162, false),
(88163, 'capela', 'Capela União Fraterna', 'São José do Rio Preto', 'São José', '', '', '', '', 'https://arquidiocesesjrp.org.br/capela-uniao-fraterna-sjriopreto/', null, null, false),
(88161, 'capela', 'Capela São Benedito', 'São José do Rio Preto', 'São José', 'Rua São Sebastião, s/n – Gonzaga de Campos São José do Rio Preto-SP – 15.035-270', '15.035-270', '', 'Padre Valdinei Lobo de Almeida', 'https://arquidiocesesjrp.org.br/capela-sao-benedito-s-j-rio-preto-sp/', -20.867787, -49.3086138, false),
(88155, 'capela', 'Capela Imaculada Conceição de Nossa Senhora', 'São José do Rio Preto', 'São José', 'Rua Joana Anderi Chalela, nº 278 – Jardim Conceição São José do Rio Preto-SP – 15.030-650', '15.030-650', '', '', 'https://arquidiocesesjrp.org.br/capela-imaculada-conceicao-de-nossa-senhora-s-j-rio-preto-sp/', -20.7898008, -49.3780914, false),
(88134, 'capela', 'Capela São Pedro', 'São José do Rio Preto', 'São José', 'Rua Maria Del Carmen, nº 1880 – Jardim Maracanã São José do Rio Preto-SP – 15.092-210', '15.092-210', '', '', 'https://arquidiocesesjrp.org.br/capela-sao-pedro-s-j-rio-preto-sp/', -20.8286515, -49.4097127, false)
on conflict (wp_id) do update set
  tipo = excluded.tipo, nome = excluded.nome, cidade = excluded.cidade, forania = excluded.forania,
  endereco = case when public.locais.endereco = '' then excluded.endereco else public.locais.endereco end,
  cep = excluded.cep, telefone = excluded.telefone, paroco = excluded.paroco, link = excluded.link,
  lat = coalesce(public.locais.lat, excluded.lat), lng = coalesce(public.locais.lng, excluded.lng),
  geo_aprox = case when public.locais.lat is null then excluded.geo_aprox else public.locais.geo_aprox end;

-- capela -> paróquia
update public.locais c set paroquia_id = p.id
from (values
(92492, 88774),
(92487, 88774),
(88956, 88951),
(88954, 88951),
(88948, 88944),
(88946, 88944),
(88942, 88938),
(88940, 88938),
(88936, 88928),
(88934, 88928),
(88932, 88928),
(88930, 88928),
(88924, 88920),
(88922, 88920),
(88918, 88908),
(88916, 88908),
(88914, 88908),
(88912, 88908),
(88910, 88908),
(88906, 88847),
(88902, 88898),
(88900, 88898),
(88896, 88892),
(88894, 88892),
(88890, 88884),
(88888, 88884),
(88886, 88884),
(88882, 88870),
(88880, 88870),
(88878, 88870),
(88876, 88870),
(88874, 88870),
(88872, 88870),
(88868, 88855),
(88865, 88855),
(88863, 88855),
(88861, 88855),
(88859, 88855),
(88857, 88855),
(88851, 88847),
(88849, 88847),
(88845, 88843),
(88841, 88838),
(88836, 88830),
(88834, 88830),
(88828, 88826),
(88823, 88814),
(88821, 88814),
(88819, 88814),
(88817, 88814),
(88812, 88800),
(88809, 88800),
(88807, 88800),
(88805, 88800),
(88803, 88800),
(88798, 88793),
(88796, 88793),
(88791, 88774),
(88789, 88774),
(88787, 88774),
(88776, 88774),
(88767, 88763),
(88756, 88748),
(88752, 88726),
(88740, 88726),
(88734, 88726),
(88732, 88726),
(88730, 88726),
(88728, 88726),
(88723, 88651),
(88649, 88645),
(88642, 88617),
(88640, 88617),
(88637, 88617),
(88634, 88617),
(88632, 88617),
(88630, 88617),
(88628, 88617),
(88626, 88617),
(88624, 88617),
(88622, 88617),
(88619, 88617),
(88615, 88598),
(88613, 88598),
(88609, 88598),
(88603, 88598),
(88601, 88598),
(88595, 88580),
(88593, 88580),
(88591, 88580),
(88587, 88580),
(88585, 88580),
(88574, 88562),
(88572, 88562),
(88570, 88562),
(88568, 88562),
(88566, 88562),
(88554, 88484),
(88551, 88484),
(88481, 88446),
(88458, 88446),
(88454, 88446),
(88452, 88446),
(88448, 88446),
(88433, 88430),
(88410, 88403),
(88407, 88403),
(88401, 88399),
(88393, 88385),
(88388, 88385),
(88383, 88373),
(88381, 88373),
(88379, 88373),
(88376, 88373),
(88370, 88360),
(88368, 88360),
(88366, 88360),
(88364, 88360),
(88357, 88355),
(88352, 88349),
(88346, 88343),
(88337, 88331),
(88334, 88331),
(88320, 88308),
(88318, 88308),
(88316, 88308),
(88314, 88343),
(88312, 88308),
(88310, 88308),
(88306, 88302),
(88304, 88302),
(88227, 88219),
(88225, 88219),
(88223, 88219),
(88221, 88219),
(88217, 88213),
(88215, 88213),
(88211, 88205),
(88209, 88205),
(88207, 88205),
(88203, 88201),
(88198, 88192),
(88194, 88192),
(88188, 88184),
(88186, 88184),
(88181, 88177),
(88179, 88177),
(88175, 88169),
(88171, 88169),
(88167, 88165),
(88161, 88159),
(88155, 88153),
(88134, 88132)
) as v(capela_wp, paroquia_wp)
join public.locais p on p.wp_id = v.paroquia_wp
where c.wp_id = v.capela_wp and c.paroquia_id is null;


-- Atualização 2: paróquias e capelas podem ser "excluídas" sem apagar do banco (ficam ocultas e podem ser restauradas).
alter table public.locais add column if not exists ativo boolean not null default true;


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
