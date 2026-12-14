// Converte endereços de data/locais.json em latitude/longitude usando o Nominatim (OpenStreetMap).
// Respeita o limite de 1 requisição/segundo. Resultados ficam em cache em data/geocache.json.
// Uso: node scripts/geocodificar.mjs
import fs from 'node:fs';

const locais = JSON.parse(fs.readFileSync('data/locais.json', 'utf8'));
const CACHE = 'data/geocache.json';
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Caixa aproximada da região da Arquidiocese, para descartar resultados de outros estados
const LIMITE = { latMin: -21.6, latMax: -19.9, lngMin: -50.4, lngMax: -48.6 };
const dentro = (lat, lng) => lat > LIMITE.latMin && lat < LIMITE.latMax && lng > LIMITE.lngMin && lng < LIMITE.lngMax;

async function nominatim(params) {
  const chave = JSON.stringify(params);
  if (chave in cache) return cache[chave];
  const qs = new URLSearchParams({ ...params, format: 'jsonv2', limit: '1', countrycodes: 'br' });
  await espera(1100);
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
    headers: { 'User-Agent': 'natal-paroquias-arquidiocese-sjrp/1.0 (cadastro de horarios de missa)' },
  });
  const j = r.ok ? await r.json() : [];
  const res = j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
  cache[chave] = res;
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  return res;
}

// Cidade usada na busca (distritos de Rio Preto)
const cidadeBusca = (c) => (['Talhados', 'Engenheiro Schmitt'].includes(c) ? 'São José do Rio Preto' : c);

function limparRua(endereco) {
  let rua = endereco.split(/\s+[–-]\s+/)[0];
  rua = rua.replace(/n[º°o]\.?\s*/gi, '').replace(/s\/n/gi, '').replace(/,\s*$/, '').replace(/\s+/g, ' ').trim();
  return rua;
}

let ok = 0, falha = 0;
for (const l of locais) {
  l.lat = null; l.lng = null;
  if (!l.endereco) continue;
  const city = cidadeBusca(l.cidade);
  const rua = limparRua(l.endereco);
  const bairro = (l.endereco.split(/\s+[–-]\s+/)[1] || '').replace(new RegExp(l.cidade + '.*$', 'i'), '').trim();
  const bairroLimpo = bairro.replace(/^(bairro|distrito)\s+/i, '').replace(/[-/]?\s*SP.*$/i, '').trim();
  const tentativas = [
    { p: { street: rua, city, state: 'São Paulo' } },
    { p: { q: `${rua}, ${bairro}, ${city}, SP` } },
    { p: { q: `${rua}, ${city}, SP` } },
    { p: { q: `${l.nome}, ${city}, SP` } },
    // aproximados: centro do bairro ou da cidade
    ...(bairroLimpo && !/^centro$/i.test(bairroLimpo) ? [{ p: { q: `${bairroLimpo}, ${city}, SP` }, aprox: true }] : []),
    ...(/^centro$/i.test(bairroLimpo) || !bairroLimpo ? [{ p: { city: l.cidade, state: 'São Paulo' }, aprox: true }] : []),
  ];
  l.geo_aprox = false;
  for (const t of tentativas) {
    const r = await nominatim(t.p);
    if (r && dentro(r.lat, r.lng)) { l.lat = r.lat; l.lng = r.lng; l.geo_aprox = !!t.aprox; break; }
  }
  if (l.lat) ok++; else falha++;
  process.stdout.write(`\r${ok} ok, ${falha} sem coordenada`);
}
fs.writeFileSync('data/locais.json', JSON.stringify(locais, null, 2));
const aprox = locais.filter((l) => l.geo_aprox);
fs.writeFileSync('data/geocodificacao.txt', `${ok} com coordenada (${aprox.length} aproximadas), ${falha} com endereço mas sem coordenada\n` +
  '\nSem coordenada:\n' + locais.filter((l) => l.endereco && !l.lat).map((l) => `${l.nome} – ${l.cidade} | ${l.endereco}`).join('\n') +
  '\n\nAproximadas (centro do bairro/cidade):\n' + aprox.map((l) => `${l.nome} – ${l.cidade} | ${l.endereco}`).join('\n'));
console.log('\nfim');
