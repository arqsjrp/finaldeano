import { NextResponse } from 'next/server';
import { eAdmin } from '@/lib/admin-auth';
import { registrar } from '@/lib/atividades';
import { db } from '@/lib/db';

// Cópia de segurança de todas as tabelas em um arquivo .json (o plano gratuito do Supabase não faz backup automático).
const TABELAS = ['foranias', 'locais', 'envios', 'horarios', 'atividades'] as const;

async function tudo(tabela: string) {
  const linhas: unknown[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db().from(tabela).select('*').order('id').range(de, de + 999);
    if (error) return { erro: error.message, linhas };
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) return { linhas };
  }
}

export async function GET() {
  if (!(await eAdmin())) return NextResponse.json({ erro: 'não autorizado' }, { status: 401 });
  const conteudo: Record<string, unknown> = { gerado_em: new Date().toISOString() };
  for (const t of TABELAS) {
    const r = await tudo(t);
    conteudo[t] = r.erro ? { erro: r.erro } : r.linhas;
  }
  await registrar('envio', 'backup', 'Baixou uma cópia de segurança do banco.', {});
  const nome = `backup-finaldeano-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  return new NextResponse(JSON.stringify(conteudo, null, 1), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nome}"`,
      'Cache-Control': 'no-store',
    },
  });
}
