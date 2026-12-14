'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { criarSessao, eAdmin, encerrarSessao, senhaConfere } from '@/lib/admin-auth';
import { db } from '@/lib/db';
import { geocodificarParoquia } from '@/lib/geo';

export async function entrar(_estado: { erro?: string } | undefined, form: FormData) {
  const senha = String(form.get('senha') ?? '');
  if (!senhaConfere(senha)) {
    await new Promise((r) => setTimeout(r, 1200)); // dificulta tentativas em massa
    return { erro: 'Senha incorreta' };
  }
  await criarSessao();
  redirect('/admin');
}

export async function sair() {
  await encerrarSessao();
  redirect('/admin');
}

async function exigirAdmin() {
  if (!(await eAdmin())) throw new Error('Não autorizado');
}

export async function aprovar(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  const { data: envio } = await db().from('envios').select('paroquia_id').eq('id', id).single();
  const { error } = await db().rpc('aprovar_envio', { p_envio: id });
  if (error) throw new Error(error.message);
  if (envio) after(() => geocodificarParoquia(envio.paroquia_id));
  revalidatePath('/admin');
  revalidatePath('/');
}

export async function rejeitar(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  const motivo = String(form.get('motivo') ?? '').slice(0, 500);
  const { error } = await db()
    .from('envios')
    .update({ status: 'rejeitado', motivo, revisado_em: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pendente');
  if (error) throw new Error(error.message);
  revalidatePath('/admin');
}

/** Tira do ar todos os horários de uma paróquia (os envios aprovados dela vão para o Histórico). */
export async function despublicar(form: FormData) {
  await exigirAdmin();
  const paroquiaId = Number(form.get('paroquia_id'));
  if (!Number.isInteger(paroquiaId) || paroquiaId <= 0) return;
  const { error } = await db().from('horarios').delete().eq('paroquia_id', paroquiaId);
  if (error) throw new Error(error.message);
  await db()
    .from('envios')
    .update({ status: 'rejeitado', motivo: 'Retirado do ar pelo administrador', revisado_em: new Date().toISOString() })
    .eq('paroquia_id', paroquiaId)
    .eq('status', 'aprovado');
  revalidatePath('/admin');
  revalidatePath('/');
}
