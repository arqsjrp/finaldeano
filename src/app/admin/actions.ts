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

// ---------- Paróquias e capelas ----------

type ResultadoLocal = { ok: boolean; msg: string };

const texto = (form: FormData, campo: string, max: number) => String(form.get(campo) ?? '').trim().slice(0, max);

async function paroquiaValida(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { data } = await db().from('locais').select('id,tipo,cidade,forania').eq('id', id).maybeSingle();
  return data && data.tipo === 'paroquia' ? data : null;
}

/**
 * Salva nome, endereço e paróquia de uma capela. Cada capela pertence a uma única paróquia.
 * Ao trocar de paróquia, os horários da capela passam para a paróquia nova.
 */
export async function salvarCapela(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const id = Number(form.get('id'));
  const nome = texto(form, 'nome', 200);
  const endereco = texto(form, 'endereco', 300);
  const novaParoquia = Number(form.get('paroquia_id'));
  if (nome.length < 3) return { ok: false, msg: 'Informe o nome da capela.' };

  const { data: capela } = await db().from('locais').select('id,tipo,endereco,paroquia_id').eq('id', id).maybeSingle();
  if (!capela || capela.tipo !== 'capela') return { ok: false, msg: 'Capela não encontrada.' };
  const par = await paroquiaValida(novaParoquia);
  if (!par) return { ok: false, msg: 'Escolha a paróquia da capela.' };

  const mudouEndereco = (capela.endereco ?? '') !== endereco;
  const { error } = await db()
    .from('locais')
    .update({
      nome,
      endereco,
      paroquia_id: par.id,
      ...(capela.paroquia_id !== par.id ? { forania: par.forania } : {}),
      ...(mudouEndereco ? { lat: null, lng: null, geo_aprox: false } : {}),
    })
    .eq('id', id);
  if (error) return { ok: false, msg: error.message };

  if (capela.paroquia_id !== par.id) {
    await db().from('horarios').update({ paroquia_id: par.id }).eq('local_id', id);
  }
  if (mudouEndereco && endereco) after(() => geocodificarParoquia(par.id));
  revalidatePath('/admin/locais');
  revalidatePath('/');
  return { ok: true, msg: 'Capela salva.' };
}

/** Cadastra uma capela nova numa paróquia. */
export async function criarCapela(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const nome = texto(form, 'nome', 200);
  const endereco = texto(form, 'endereco', 300);
  const par = await paroquiaValida(Number(form.get('paroquia_id')));
  if (!par) return { ok: false, msg: 'Paróquia não encontrada.' };
  if (nome.length < 3) return { ok: false, msg: 'Informe o nome da capela.' };

  const { error } = await db()
    .from('locais')
    .insert({ tipo: 'capela', nome, endereco, cidade: par.cidade, forania: par.forania, paroquia_id: par.id });
  if (error) return { ok: false, msg: error.message };
  if (endereco) after(() => geocodificarParoquia(par.id));
  revalidatePath('/admin/locais');
  return { ok: true, msg: 'Capela cadastrada.' };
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
