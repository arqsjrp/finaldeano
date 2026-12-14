// Importa paróquias e capelas do site da Arquidiocese (API do WordPress)
// e gera data/locais.json. Uso: node scripts/importar-locais.mjs
import fs from 'node:fs';

const BASE = 'https://arquidiocesesjrp.org.br/wp-json/wp/v2';
const CAT_PAROQUIA = 286;
const CAT_CAPELA = 317;

const FORANIAS = {
  315: 'Beata Assunta Marchetti',
  299: 'Monsenhor Ângelo Angioni',
  316: 'Nossa Senhora Aparecida',
  304: 'Nossa Senhora do Carmo',
  305: 'Sagrado Coração de Jesus',
  461: 'Santo Antônio de Pádua',
  306: 'São José',
  307: 'São Judas Tadeu',
  308: 'Senhor Bom Jesus dos Castores',
};

const CIDADES = {
  3: 'Talhados', 4: 'Uchôa', 5: 'Poloni', 274: 'Ubarana', 276: 'Potirendaba', 278: 'São José do Rio Preto',
  280: 'Nova Aliança', 281: 'Nova Granada', 282: 'Onda Verde', 283: 'Orindiúva', 285: 'Palestina',
  289: 'Monte Aprazível', 290: 'Neves Paulista', 291: 'Nipoã', 294: 'Jaci', 295: 'José Bonifácio',
  296: 'Mendonça', 297: 'Mirassol', 298: 'Mirassolândia', 300: 'Guapiaçu', 301: 'Icém', 303: 'Ipiguá',
  310: 'Engenheiro Schmitt', 318: 'Cedral', 324: 'Bady Bassitt', 325: 'Adolfo', 326: 'Altair', 327: 'Bálsamo',
};

function decode(s) {
  return s
    .replace(/&#8211;|&#8212;/g, '–')
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}
const texto = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const norm = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

async function buscar(cat) {
  const res = [];
  for (let p = 1; p < 20; p++) {
    const r = await fetch(`${BASE}/posts?categories=${cat}&per_page=100&page=${p}&_fields=id,slug,title,link,categories,content`);
    if (!r.ok) break;
    const j = await r.json();
    if (!j.length) break;
    res.push(...j);
  }
  return res;
}

function entre(t, ini, fim) {
  const i = t.indexOf(ini);
  if (i < 0) return '';
  const resto = t.slice(i + ini.length);
  const f = fim.map((x) => resto.indexOf(x)).filter((x) => x >= 0);
  return (f.length ? resto.slice(0, Math.min(...f)) : resto).trim();
}

function parse(post, tipo) {
  const titulo = decode(post.title.rendered).trim();
  const [nomeBruto, cidadeBruta] = titulo.split(/\s+–\s+/);
  const cidCat = post.categories.find((c) => CIDADES[c]);
  const cidade = cidCat ? CIDADES[cidCat] : (cidadeBruta || '').replace(/-SP$/i, '').trim();
  const forCat = post.categories.find((c) => FORANIAS[c]);
  const t = texto(post.content.rendered);
  const endereco = entre(t, 'Endereço', ['Confissões', 'Contatos', 'Secretaria']).replace(/^:\s*/, '');
  const telefone = (t.match(/\(\d{2}\)\s?\d{4,5}-?\d{4}/) || [''])[0];
  const atendimento = entre(t, 'Atendimento na', ['Endereço', 'Confissões']).replace(/^Secretaria( da)?/i, '').trim();
  const cep = (endereco.match(/\d{2}\.?\d{3}-?\d{2,3}/) || [''])[0];
  const pároco = entre(t, 'Pároco –', ['Celebrações', 'Secretaria']) || entre(t, 'Pároco -', ['Celebrações', 'Secretaria']);
  return {
    wp_id: post.id,
    tipo,
    nome: nomeBruto.trim(),
    cidade,
    forania: forCat ? FORANIAS[forCat] : null,
    endereco,
    cep,
    telefone,
    paroco: pároco,
    link: post.link,
    _atendimento: atendimento,
    _texto: norm(t),
  };
}

const par = (await buscar(CAT_PAROQUIA)).map((p) => parse(p, 'paroquia'));
const cap = (await buscar(CAT_CAPELA)).map((p) => parse(p, 'capela'));

// Liga cada capela à sua paróquia
const semVinculo = [];
for (const c of cap) {
  const mesmaCidade = par.filter((p) => norm(p.cidade) === norm(c.cidade));
  let alvo = null;
  if (c._atendimento) {
    const a = norm(c._atendimento.replace(/[–-].*$/, ''));
    alvo =
      par.find((p) => a.includes(norm(p.nome)) && norm(p.cidade) === norm(c.cidade)) ||
      par.find((p) => a.includes(norm(p.nome))) ||
      par.find((p) => norm(p.nome).includes(a) && a.length > 8);
  }
  if (!alvo && c.paroco) {
    const mesmos = par.filter((p) => p.paroco && norm(p.paroco) === norm(c.paroco));
    alvo = mesmos.find((p) => norm(p.cidade) === norm(c.cidade)) || (mesmos.length === 1 ? mesmos[0] : null);
  }
  if (!alvo && c._atendimento && mesmaCidade.length) {
    // tolerante a erros de digitação: maior número de palavras em comum
    const pal = new Set(norm(c._atendimento).split(' ').filter((w) => w.length > 3));
    const pontos = mesmaCidade.map((p) => [p, norm(p.nome).split(' ').filter((w) => pal.has(w)).length]);
    pontos.sort((a, b) => b[1] - a[1]);
    if (pontos[0][1] >= 2 && (pontos.length === 1 || pontos[0][1] > pontos[1][1])) alvo = pontos[0][0];
  }
  if (!alvo) {
    // a paróquia costuma citar suas capelas no texto de horários
    const n = norm(c.nome);
    const citam = mesmaCidade.filter((p) => p._texto.includes(n));
    if (citam.length === 1) alvo = citam[0];
  }
  if (!alvo && mesmaCidade.length === 1) alvo = mesmaCidade[0];
  c.paroquia_wp_id = alvo ? alvo.wp_id : null;
  if (alvo && !c.forania) c.forania = alvo.forania;
  if (!alvo) semVinculo.push(`${c.nome} – ${c.cidade} | atendimento="${c._atendimento}" | paroco="${c.paroco}"`);
}

const locais = [...par, ...cap].map(({ _atendimento, _texto, ...r }) => r);
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/locais.json', JSON.stringify(locais, null, 2));
const semForania = locais.filter((l) => !l.forania).map((l) => `${l.tipo}: ${l.nome} – ${l.cidade}`);
const semEndereco = locais.filter((l) => !l.endereco).map((l) => `${l.tipo}: ${l.nome} – ${l.cidade}`);
fs.writeFileSync(
  'data/relatorio-importacao.txt',
  [
    `Paróquias: ${par.length}`,
    `Capelas: ${cap.length}`,
    `\nCapelas sem paróquia identificada (${semVinculo.length}):`,
    ...semVinculo,
    `\nSem forania (${semForania.length}):`,
    ...semForania,
    `\nSem endereço (${semEndereco.length}):`,
    ...semEndereco,
  ].join('\n'),
);
console.log('ok');
