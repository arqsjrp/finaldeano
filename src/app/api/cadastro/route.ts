import { NextResponse } from 'next/server';
import { nomeParoquia, registrar, resumoAlteracoes } from '@/lib/atividades';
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
  await registrar(
    'envio',
    'recebido',
    `Recebeu envio de ${r.data.responsavel} (${r.data.contato}) da ${await nomeParoquia(r.data.paroquia_id)}: ${resumoAlteracoes(res.lista)}.`,
    { envio_id: res.id, paroquia_id: r.data.paroquia_id, alteracoes: res.lista },
    r.data.responsavel,
  );
  return NextResponse.json({ ok: true, alteracoes: res.alteracoes });
}
