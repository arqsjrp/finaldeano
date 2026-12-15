import { NextResponse } from 'next/server';
import { eAdmin } from '@/lib/admin-auth';
import { db } from '@/lib/db';

// Quantos envios estão aguardando aprovação (usado pelo alerta do admin).
export async function GET() {
  if (!(await eAdmin())) return NextResponse.json({ erro: 'não autorizado' }, { status: 401 });
  const { count, error } = await db().from('envios').select('id', { count: 'exact', head: true }).eq('status', 'pendente');
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ pendentes: count ?? 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
