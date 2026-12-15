import { NextResponse } from 'next/server';
import { gravarEnvio } from '@/lib/envio';
import { envioSchema } from '@/lib/validacao';

// Envio das paróquias: fica pendente até o administrador aprovar.
export async function POST(req: Request) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Dados inválidos' }, { status: 400 });
  }
  const r = envioSchema.safeParse(corpo);
  if (!r.success) return NextResponse.json({ erro: r.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 });
  if (r.data.site) return NextResponse.json({ ok: true }); // robô: finge sucesso

  const res = await gravarEnvio(r.data);
  if (!res.ok) return NextResponse.json({ erro: res.erro }, { status: res.status });
  return NextResponse.json({ ok: true, alteracoes: res.alteracoes });
}
