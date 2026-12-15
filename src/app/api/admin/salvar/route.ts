import { NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { eAdmin } from '@/lib/admin-auth';
import { db } from '@/lib/db';
import { nomeParoquia, registrar, resumoAlteracoes } from '@/lib/atividades';
import { gravarEnvio } from '@/lib/envio';
import { geocodificarParoquia } from '@/lib/geo';
import { envioSchema } from '@/lib/validacao';

// Edição feita pelo administrador: grava as alterações e publica na hora (sem passar pela fila de aprovação).
export async function POST(req: Request) {
  if (!(await eAdmin())) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo no /admin.' }, { status: 401 });

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Dados inválidos' }, { status: 400 });
  }
  const r = envioSchema.safeParse({ ...(corpo as object), responsavel: 'Administração', contato: 'Edição pelo /admin' });
  if (!r.success) return NextResponse.json({ erro: r.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 });

  const res = await gravarEnvio(r.data);
  if (!res.ok) return NextResponse.json({ erro: res.erro }, { status: res.status });

  const { error } = await db().rpc('aprovar_envio', { p_envio: res.id });
  if (error) {
    console.error(error);
    return NextResponse.json({ erro: 'Salvo, mas não foi possível publicar. Aprove na aba "Aguardando aprovação".' }, { status: 500 });
  }
  await registrar(
    'horarios',
    'editados',
    `Editou e publicou os horários da ${await nomeParoquia(r.data.paroquia_id)}: ${resumoAlteracoes(res.lista)}.`,
    { envio_id: res.id, paroquia_id: r.data.paroquia_id, alteracoes: res.lista },
  );
  after(() => geocodificarParoquia(r.data.paroquia_id));
  revalidatePath('/');
  revalidatePath('/admin');
  return NextResponse.json({ ok: true, alteracoes: res.alteracoes });
}
