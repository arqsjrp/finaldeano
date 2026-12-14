import { NextResponse } from 'next/server';
import { versaoParaEdicao } from '@/lib/dados';

// Retorna a última versão informada pela paróquia (sem dados do responsável),
// para o formulário já vir preenchido em um reenvio.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ erro: 'id inválido' }, { status: 400 });
  const v = await versaoParaEdicao(id);
  return NextResponse.json(v, { headers: { 'Cache-Control': 'no-store' } });
}
