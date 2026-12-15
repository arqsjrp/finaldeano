// Junta schema.sql + funcoes.sql + seed.sql em supabase/instalar.sql (um único arquivo para colar no SQL Editor).
import fs from 'node:fs';

const partes = ['schema.sql', 'funcoes.sql', 'seed.sql', 'atualizacao-2.sql', 'atualizacao-3.sql', 'atualizacao-4.sql'].map((f) => fs.readFileSync(`supabase/${f}`, 'utf8'));
const sql =
  '-- Instalação completa: tabelas, função de aprovação e paróquias/capelas.\n' +
  '-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode ser rodado de novo sem perder dados.\n\n' +
  partes.join('\n\n');
fs.writeFileSync('supabase/instalar.sql', sql);
const locais = (sql.match(/^\(\d+, '(paroquia|capela)'/gm) || []).length;
console.log(`instalar.sql: ${sql.length} caracteres, ${locais} locais`);
