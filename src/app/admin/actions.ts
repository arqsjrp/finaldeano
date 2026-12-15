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
  const { data } = await db().from('locais').select('id,tipo,cidade,forania,ativo').eq('id', id).maybeSingle();
  return data && data.tipo === 'paroquia' && data.ativo ? data : null;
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

/** Edita os dados de uma paróquia. Se a forania mudar, as capelas dela acompanham. */
export async function salvarParoquia(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const id = Number(form.get('id'));
  const par = await paroquiaValida(id);
  if (!par) return { ok: false, msg: 'Paróquia não encontrada.' };
  const nome = texto(form, 'nome', 200);
  const cidade = texto(form, 'cidade', 100);
  const forania = texto(form, 'forania', 120);
  const endereco = texto(form, 'endereco', 300);
  const telefone = texto(form, 'telefone', 60);
  if (nome.length < 3) return { ok: false, msg: 'Informe o nome da paróquia.' };
  if (!cidade) return { ok: false, msg: 'Informe a cidade.' };

  const { data: atual } = await db().from('locais').select('endereco').eq('id', id).single();
  const mudouEndereco = (atual?.endereco ?? '') !== endereco;
  const { error } = await db()
    .from('locais')
    .update({
      nome,
      cidade,
      forania: forania || null,
      endereco,
      telefone,
      ...(mudouEndereco ? { lat: null, lng: null, geo_aprox: false } : {}),
    })
    .eq('id', id);
  if (error) return { ok: false, msg: error.message };
  if (forania && forania !== par.forania) await db().from('locais').update({ forania }).eq('paroquia_id', id);
  if (mudouEndereco && endereco) after(() => geocodificarParoquia(id));
  revalidatePath('/admin/locais');
  revalidatePath('/');
  return { ok: true, msg: 'Paróquia salva.' };
}

// ---------- Foranias ----------
// A forania é guardada como texto em cada paróquia e capela; estas ações mantêm as duas sempre iguais.

const nomeForania = (s: string) => s.replace(/^forania\s+/i, '').replace(/\s+/g, ' ').trim().slice(0, 120);

function revalidarForanias() {
  revalidatePath('/admin/foranias');
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

async function foraniaAtiva(nome: string) {
  const { data } = await db().from('foranias').select('id,nome').eq('nome', nome).eq('ativo', true).maybeSingle();
  return data;
}

/** Cria uma forania (pode começar sem paróquias). */
export async function criarForania(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const nome = nomeForania(String(form.get('nome') ?? ''));
  if (nome.length < 3) return { ok: false, msg: 'Informe o nome da forania.' };
  const { data: existente } = await db().from('foranias').select('id,ativo').eq('nome', nome).maybeSingle();
  if (existente?.ativo) return { ok: false, msg: 'Já existe uma forania com esse nome.' };
  const { error } = existente
    ? await db().from('foranias').update({ ativo: true }).eq('id', existente.id) // estava excluída: volta
    : await db().from('foranias').insert({ nome });
  if (error) return { ok: false, msg: error.message };
  revalidarForanias();
  return { ok: true, msg: `Forania "${nome}" criada.` };
}

/** Corrige o nome de uma forania na lista e em todas as paróquias e capelas dela. */
export async function renomearForania(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const id = Number(form.get('id'));
  const novo = nomeForania(String(form.get('novo') ?? ''));
  if (novo.length < 3) return { ok: false, msg: 'Informe o nome da forania.' };
  const { data: atual } = await db().from('foranias').select('id,nome').eq('id', id).maybeSingle();
  if (!atual) return { ok: false, msg: 'Forania não encontrada.' };
  if (novo === atual.nome) return { ok: true, msg: 'Nada mudou.' };
  const { data: outra } = await db().from('foranias').select('id').eq('nome', novo).maybeSingle();
  if (outra) return { ok: false, msg: `Já existe a forania "${novo}". Para juntar as duas, mova as paróquias e exclua esta.` };

  const { error } = await db().from('foranias').update({ nome: novo }).eq('id', id);
  if (error) return { ok: false, msg: error.message };
  await db().from('locais').update({ forania: novo }).eq('forania', atual.nome);
  revalidarForanias();
  return { ok: true, msg: `Forania renomeada para "${novo}".` };
}

/** Coloca uma paróquia (e todas as capelas dela) em outra forania. */
export async function moverParaForania(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const par = await paroquiaValida(Number(form.get('paroquia_id')));
  if (!par) return { ok: false, msg: 'Escolha a paróquia.' };
  const f = await foraniaAtiva(String(form.get('forania') ?? ''));
  if (!f) return { ok: false, msg: 'Escolha a forania.' };
  const { error } = await db().from('locais').update({ forania: f.nome }).or(`id.eq.${par.id},paroquia_id.eq.${par.id}`);
  if (error) return { ok: false, msg: error.message };
  revalidarForanias();
  return { ok: true, msg: 'Paróquia movida.' };
}

/**
 * "Exclui" uma forania: fica oculta, mas continua no banco e pode ser restaurada.
 * Se ela tiver paróquias, elas (com as capelas) vão para a forania de destino escolhida.
 */
export async function excluirForania(_e: ResultadoLocal | undefined, form: FormData): Promise<ResultadoLocal> {
  await exigirAdmin();
  const id = Number(form.get('id'));
  const { data: atual } = await db().from('foranias').select('id,nome').eq('id', id).maybeSingle();
  if (!atual) return { ok: false, msg: 'Forania não encontrada.' };

  const { count } = await db()
    .from('locais')
    .select('id', { count: 'exact', head: true })
    .eq('tipo', 'paroquia')
    .eq('ativo', true)
    .eq('forania', atual.nome);
  if (count) {
    const destino = await foraniaAtiva(String(form.get('destino') ?? ''));
    if (!destino || destino.id === id) return { ok: false, msg: 'Escolha para qual forania as paróquias vão.' };
    const { error } = await db().from('locais').update({ forania: destino.nome }).eq('forania', atual.nome);
    if (error) return { ok: false, msg: error.message };
  }
  const { error } = await db().from('foranias').update({ ativo: false }).eq('id', id);
  if (error) return { ok: false, msg: error.message };
  revalidarForanias();
  return { ok: true, msg: 'Forania excluída.' };
}

export async function restaurarForania(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  await db().from('foranias').update({ ativo: true }).eq('id', id);
  revalidarForanias();
}

/** Tira a capela da paróquia (ela volta para "sem paróquia"). Os horários dela saem do site. */
export async function removerDaParoquia(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  await db().from('horarios').delete().eq('local_id', id);
  await db().from('locais').update({ paroquia_id: null }).eq('id', id).eq('tipo', 'capela');
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

/** "Exclui" uma paróquia ou capela: fica oculta em todo o site, mas continua no banco e pode ser restaurada. */
export async function desativarLocal(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { error } = await db().from('locais').update({ ativo: false }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

export async function restaurarLocal(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { error } = await db().from('locais').update({ ativo: true }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

/**
 * Apaga um envio (usado para limpar testes). Se ele estava publicado,
 * os horários que ele colocou no site também saem.
 */
export async function excluirEnvio(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await db().from('horarios').delete().eq('envio_id', id);
  // envios que apontavam para este como "corrigido" deixam de apontar
  await db().from('envios').update({ origem_envio_id: null }).eq('origem_envio_id', id);
  const { error } = await db().from('envios').delete().eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin');
  revalidatePath('/');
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
