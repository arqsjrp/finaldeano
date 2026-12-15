// atualizacao-5.sql = registro de atividades (atualizacao-4) + marcadores e nova função de aprovação (funcoes.sql).
import fs from 'node:fs';
const sql =
  '-- Atualização 5: registro de atividades + marcadores das missas (Missa do Galo, Libras, acessível, coral).\n' +
  '-- Pode ser rodada mais de uma vez sem problema.\n\n' +
  fs.readFileSync('supabase/atualizacao-4.sql', 'utf8') +
  '\n\n' +
  fs.readFileSync('supabase/funcoes.sql', 'utf8');
fs.writeFileSync('supabase/atualizacao-5.sql', sql);
console.log('atualizacao-5.sql gerado');
