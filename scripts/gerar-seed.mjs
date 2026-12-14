// Gera supabase/seed.sql a partir de data/locais.json.
// Pode ser rodado mais de uma vez: atualiza os locais existentes pelo wp_id (não apaga horários nem envios).
import fs from 'node:fs';

const locais = JSON.parse(fs.readFileSync('data/locais.json', 'utf8'));
const s = (v) => (v === null || v === undefined || v === '' ? "''" : `'${String(v).replace(/'/g, "''")}'`);
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'null');

const linhas = locais.map(
  (l) =>
    `(${l.wp_id}, ${s(l.tipo)}, ${s(l.nome)}, ${s(l.cidade)}, ${l.forania ? s(l.forania) : 'null'}, ${s(l.endereco)}, ${s(l.cep)}, ${s(l.telefone)}, ${s(l.paroco)}, ${s(l.link)}, ${n(l.lat)}, ${n(l.lng)}, ${l.geo_aprox ? 'true' : 'false'})`,
);

const vinculos = locais
  .filter((l) => l.tipo === 'capela' && l.paroquia_wp_id)
  .map((l) => `(${l.wp_id}, ${l.paroquia_wp_id})`);

const sql = `-- Gerado por scripts/gerar-seed.mjs a partir do site da Arquidiocese. Rode no SQL Editor do Supabase depois do schema.sql.
insert into public.locais (wp_id, tipo, nome, cidade, forania, endereco, cep, telefone, paroco, link, lat, lng, geo_aprox) values
${linhas.join(',\n')}
on conflict (wp_id) do update set
  tipo = excluded.tipo, nome = excluded.nome, cidade = excluded.cidade, forania = excluded.forania,
  endereco = case when public.locais.endereco = '' then excluded.endereco else public.locais.endereco end,
  cep = excluded.cep, telefone = excluded.telefone, paroco = excluded.paroco, link = excluded.link,
  lat = coalesce(public.locais.lat, excluded.lat), lng = coalesce(public.locais.lng, excluded.lng),
  geo_aprox = case when public.locais.lat is null then excluded.geo_aprox else public.locais.geo_aprox end;

-- capela -> paróquia
update public.locais c set paroquia_id = p.id
from (values
${vinculos.join(',\n')}
) as v(capela_wp, paroquia_wp)
join public.locais p on p.wp_id = v.paroquia_wp
where c.wp_id = v.capela_wp and c.paroquia_id is null;
`;
fs.writeFileSync('supabase/seed.sql', sql);
console.log(`seed.sql: ${linhas.length} locais, ${vinculos.length} vínculos`);
