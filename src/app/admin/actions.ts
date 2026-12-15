'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { criarSessao, eAdmin, encerrarSessao, senhaConfere } from '@/lib/admin-auth';
import { diferencas, registrar } from '@/lib/atividades';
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

/** nome do local (paróquia ou capela) para as frases do registro */
async function nomeLocal(id: number | null | undefined): Promise<string> {
  if (!id) return '—';
  const { data } = await db().from('locais').select('nome,cidade').eq('id', id).maybeSingle();
  return data ? `${data.nome} (${data.cidade})` : `#${id}`;
}

async function resumoEnvio(id: string) {
  const { data } = await db()
    .from('envios')
    .select('id,paroquia_id,responsavel,status,alteracoes,criado_em')
    .eq('id', id)
    .maybeSingle();
  return data;
}

// ---------- Envios ----------

export async function aprovar(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  const envio = await resumoEnvio(id);
  const { error } = await db().rpc('aprovar_envio', { p_envio: id });
  if (error) throw new Error(error.message);
  if (envio) {
    const n = (envio.alteracoes as unknown[] | null)?.length ?? 0;
    await registrar(
      'envio',
      envio.status === 'pendente' ? 'aprovado' : 'reaplicado',
      `${envio.status === 'pendente' ? 'Aprovou' : 'Reaplicou'} o envio de ${envio.responsavel} da ${await nomeLocal(envio.paroquia_id)} (${n} ${n === 1 ? 'alteração' : 'alterações'}).`,
      { envio_id: id, paroquia_id: envio.paroquia_id, alteracoes: envio.alteracoes },
    );
    after(() => geocodificarParoquia(envio.paroquia_id));
  }
  revalidatePath('/admin');
  revalidatePath('/');
}

export async function rejeitar(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  const motivo = String(form.get('motivo') ?? '').slice(0, 500);
  const envio = await resumoEnvio(id);
  const { error } = await db()
    .from('envios')
    .update({ status: 'rejeitado', motivo, revisado_em: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pendente');
  if (error) throw new Error(error.message);
  if (envio) {
    await registrar(
      'envio',
      'rejeitado',
      `Rejeitou o envio de ${envio.responsavel} da ${await nomeLocal(envio.paroquia_id)}${motivo ? `. Motivo: ${motivo}` : '.'}`,
      { envio_id: id, paroquia_id: envio.paroquia_id, motivo },
    );
  }
  revalidatePath('/admin');
}

/**
 * Apaga um envio (usado para limpar testes). Se ele estava publicado,
 * os horários que ele colocou no site também saem.
 */
export async function excluirEnvio(form: FormData) {
  await exigirAdmin();
  const id = String(form.get('id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const envio = await resumoEnvio(id);
  const { count } = await db().from('horarios').delete({ count: 'exact' }).eq('envio_id', id);
  // envios que apontavam para este como "corrigido" deixam de apontar
  await db().from('envios').update({ origem_envio_id: null }).eq('origem_envio_id', id);
  const { error } = await db().from('envios').delete().eq('id', id);
  if (error) throw new Error(error.message);
  if (envio) {
    await registrar(
      'envio',
      'excluido',
      `Excluiu o envio de ${envio.responsavel} da ${await nomeLocal(envio.paroquia_id)} (estava ${envio.status})${count ? `; ${count} ${count === 1 ? 'horário saiu' : 'horários saíram'} do site` : ''}.`,
      { envio_id: id, paroquia_id: envio.paroquia_id, status: envio.status, alteracoes: envio.alteracoes, horarios_removidos: count ?? 0 },
    );
  }
  revalidatePath('/admin');
  revalidatePath('/');
}

/** Tira do ar todos os horários de uma paróquia (os envios aprovados dela vão para o Histórico). */
export async function despublicar(form: FormData) {
  await exigirAdmin();
  const paroquiaId = Number(form.get('paroquia_id'));
  if (!Number.isInteger(paroquiaId) || paroquiaId <= 0) return;
  const { count, error } = await db().from('horarios').delete({ count: 'exact' }).eq('paroquia_id', paroquiaId);
  if (error) throw new Error(error.message);
  await db()
    .from('envios')
    .update({ status: 'rejeitado', motivo: 'Retirado do ar pelo administrador', revisado_em: new Date().toISOString() })
    .eq('paroquia_id', paroquiaId)
    .eq('status', 'aprovado');
  await registrar('horarios', 'retirados', `Tirou do ar todos os horários da ${await nomeLocal(paroquiaId)} (${count ?? 0}).`, {
    paroquia_id: paroquiaId,
    horarios_removidos: count ?? 0,
  });
  revalidatePath('/admin');
  revalidatePath('/');
}

// ---------- Paróquias e capelas ----------

type ResultadoLocal = { ok: boolean; msg: string };

const texto = (form: FormData, campo: string, max: number) => String(form.get(campo) ?? '').trim().slice(0, max);

async function paroquiaValida(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { data } = await db().from('locais').select('id,tipo,nome,cidade,forania,ativo').eq('id', id).maybeSingle();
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

  const { data: capela } = await db().from('locais').select('id,tipo,nome,cidade,endereco,paroquia_id').eq('id', id).maybeSingle();
  if (!capela || capela.tipo !== 'capela') return { ok: false, msg: 'Capela não encontrada.' };
  const par = await paroquiaValida(novaParoquia);
  if (!par) return { ok: false, msg: 'Escolha a paróquia da capela.' };

  const mudouEndereco = (capela.endereco ?? '') !== endereco;
  const mudouParoquia = capela.paroquia_id !== par.id;
  const { error } = await db()
    .from('locais')
    .update({
      nome,
      endereco,
      paroquia_id: par.id,
      ...(mudouParoquia ? { forania: par.forania } : {}),
      ...(mudouEndereco ? { lat: null, lng: null, geo_aprox: false } : {}),
    })
    .eq('id', id);
  if (error) return { ok: false, msg: error.message };

  if (mudouParoquia) await db().from('horarios').update({ paroquia_id: par.id }).eq('local_id', id);

  const dif = diferencas(
    { nome: capela.nome, endereco: capela.endereco, paroquia: await nomeLocal(capela.paroquia_id) },
    { nome, endereco, paroquia: `${par.nome} (${par.cidade})` },
    { nome: 'nome', endereco: 'endereço', paroquia: 'paróquia' },
  );
  if (dif.texto) await registrar('capela', 'editada', `Editou a capela ${capela.nome}: ${dif.texto}.`, { capela_id: id, ...dif.mudou });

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

  const { data, error } = await db()
    .from('locais')
    .insert({ tipo: 'capela', nome, endereco, cidade: par.cidade, forania: par.forania, paroquia_id: par.id })
    .select('id')
    .single();
  if (error) return { ok: false, msg: error.message };
  await registrar('capela', 'criada', `Cadastrou a capela ${nome} na ${par.nome} (${par.cidade}).`, {
    capela_id: data?.id,
    paroquia_id: par.id,
    endereco,
  });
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

  const { data: atual } = await db().from('locais').select('nome,cidade,forania,endereco,telefone').eq('id', id).single();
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

  const dif = diferencas(atual ?? {}, { nome, cidade, forania, endereco, telefone }, {
    nome: 'nome',
    cidade: 'cidade',
    forania: 'forania',
    endereco: 'endereço',
    telefone: 'telefone',
  });
  if (dif.texto) await registrar('paroquia', 'editada', `Editou a ${atual?.nome ?? nome}: ${dif.texto}.`, { paroquia_id: id, ...dif.mudou });

  if (mudouEndereco && endereco) after(() => geocodificarParoquia(id));
  revalidatePath('/admin/locais');
  revalidatePath('/');
  return { ok: true, msg: 'Paróquia salva.' };
}

/** Grava a posição exata (arrastada no mapa) de uma paróquia ou capela. */
export async function salvarPosicao(id: number, lat: number, lng: number): Promise<ResultadoLocal> {
  await exigirAdmin();
  if (!Number.isInteger(id) || id <= 0) return { ok: false, msg: 'Local inválido.' };
  // limite da região da Arquidiocese (com folga), para evitar clique errado em outro estado
  if (!(lat > -22.5 && lat < -19 && lng > -51.5 && lng < -47.5)) return { ok: false, msg: 'Ponto fora da região da Arquidiocese.' };
  const { data: l } = await db().from('locais').select('nome,cidade,tipo,lat,lng').eq('id', id).maybeSingle();
  if (!l) return { ok: false, msg: 'Local não encontrado.' };
  const { error } = await db()
    .from('locais')
    .update({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), geo_aprox: false })
    .eq('id', id);
  if (error) return { ok: false, msg: error.message };
  await registrar(
    l.tipo === 'paroquia' ? 'paroquia' : 'capela',
    'posicao ajustada',
    `Ajustou no mapa a posição da ${l.tipo === 'paroquia' ? 'paróquia' : 'capela'} ${l.nome} (${l.cidade}).`,
    { local_id: id, antes: l.lat ? { lat: l.lat, lng: l.lng } : null, depois: { lat, lng } },
  );
  revalidatePath('/admin/locais');
  revalidatePath('/');
  return { ok: true, msg: 'Posição salva.' };
}

/** Tira a capela da paróquia (ela volta para "sem paróquia"). Os horários dela saem do site. */
export async function removerDaParoquia(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data: capela } = await db().from('locais').select('nome,paroquia_id').eq('id', id).maybeSingle();
  const { count } = await db().from('horarios').delete({ count: 'exact' }).eq('local_id', id);
  await db().from('locais').update({ paroquia_id: null }).eq('id', id).eq('tipo', 'capela');
  if (capela) {
    await registrar(
      'capela',
      'desvinculada',
      `Tirou a capela ${capela.nome} da ${await nomeLocal(capela.paroquia_id)}${count ? ` (${count} ${count === 1 ? 'horário saiu' : 'horários saíram'} do site)` : ''}.`,
      { capela_id: id, paroquia_id: capela.paroquia_id, horarios_removidos: count ?? 0 },
    );
  }
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

/** "Exclui" uma paróquia ou capela: fica oculta em todo o site, mas continua no banco e pode ser restaurada. */
export async function desativarLocal(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data: l } = await db().from('locais').select('tipo,nome,cidade').eq('id', id).maybeSingle();
  const { error } = await db().from('locais').update({ ativo: false }).eq('id', id);
  if (error) throw new Error(error.message);
  if (l) {
    await registrar(l.tipo === 'paroquia' ? 'paroquia' : 'capela', 'excluida', `Excluiu (ocultou) a ${l.tipo === 'paroquia' ? 'paróquia' : 'capela'} ${l.nome} (${l.cidade}).`, {
      local_id: id,
    });
  }
  revalidatePath('/admin/locais');
  revalidatePath('/');
}

export async function restaurarLocal(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data: l } = await db().from('locais').select('tipo,nome,cidade').eq('id', id).maybeSingle();
  const { error } = await db().from('locais').update({ ativo: true }).eq('id', id);
  if (error) throw new Error(error.message);
  if (l) {
    await registrar(l.tipo === 'paroquia' ? 'paroquia' : 'capela', 'restaurada', `Restaurou a ${l.tipo === 'paroquia' ? 'paróquia' : 'capela'} ${l.nome} (${l.cidade}).`, {
      local_id: id,
    });
  }
  revalidatePath('/admin/locais');
  revalidatePath('/');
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
  await registrar('forania', existente ? 'restaurada' : 'criada', `${existente ? 'Restaurou' : 'Criou'} a Forania ${nome}.`, { nome });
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
  await registrar('forania', 'renomeada', `Renomeou a Forania "${atual.nome}" para "${novo}".`, { forania_id: id, antes: atual.nome, depois: novo });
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
  if (f.nome === par.forania) return { ok: true, msg: 'Nada mudou.' };
  const { error } = await db().from('locais').update({ forania: f.nome }).or(`id.eq.${par.id},paroquia_id.eq.${par.id}`);
  if (error) return { ok: false, msg: error.message };
  await registrar(
    'forania',
    'paroquia movida',
    `Moveu a ${par.nome} (${par.cidade}) da Forania ${par.forania ?? '—'} para a Forania ${f.nome}.`,
    { paroquia_id: par.id, antes: par.forania, depois: f.nome },
  );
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
  let destinoNome: string | null = null;
  if (count) {
    const destino = await foraniaAtiva(String(form.get('destino') ?? ''));
    if (!destino || destino.id === id) return { ok: false, msg: 'Escolha para qual forania as paróquias vão.' };
    const { error } = await db().from('locais').update({ forania: destino.nome }).eq('forania', atual.nome);
    if (error) return { ok: false, msg: error.message };
    destinoNome = destino.nome;
  }
  const { error } = await db().from('foranias').update({ ativo: false }).eq('id', id);
  if (error) return { ok: false, msg: error.message };
  await registrar(
    'forania',
    'excluida',
    `Excluiu (ocultou) a Forania ${atual.nome}${destinoNome ? `; ${count} ${count === 1 ? 'paróquia foi' : 'paróquias foram'} para a Forania ${destinoNome}` : ''}.`,
    { forania_id: id, nome: atual.nome, destino: destinoNome, paroquias_movidas: count ?? 0 },
  );
  revalidarForanias();
  return { ok: true, msg: 'Forania excluída.' };
}

export async function restaurarForania(form: FormData) {
  await exigirAdmin();
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data: f } = await db().from('foranias').select('nome').eq('id', id).maybeSingle();
  await db().from('foranias').update({ ativo: true }).eq('id', id);
  if (f) await registrar('forania', 'restaurada', `Restaurou a Forania ${f.nome}.`, { forania_id: id });
  revalidarForanias();
}
