'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { criarForania, excluirForania, moverParaForania, renomearForania, restaurarForania } from '../actions';

type Par = { id: number; nome: string; cidade: string; forania: string | null; capelas: number };
type Forania = { id: number; nome: string; ativo: boolean };

const BTN_PEQ = 'btn btn-sec px-3 py-1.5';
const ordenarPar = (a: Par, b: Par) => a.cidade.localeCompare(b.cidade, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR');

export default function GerenciarForanias({ foranias, paroquias }: { foranias: Forania[]; paroquias: Par[] }) {
  const ativas = useMemo(() => foranias.filter((f) => f.ativo).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [foranias]);
  const excluidas = foranias.filter((f) => !f.ativo);
  const nomes = ativas.map((f) => f.nome);
  const semForania = paroquias.filter((p) => !p.forania || !nomes.includes(p.forania)).sort(ordenarPar);

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-slate-500">
          {ativas.length} foranias · {paroquias.length} paróquias
        </p>
        <NovaForania />
      </div>

      {semForania.length > 0 && (
        <section className="vidro border-vinho-200 p-5">
          <h2 className="font-serif text-lg text-vinho-600">Paróquias sem forania ({semForania.length})</h2>
          <p className="text-sm text-slate-500">Escolha a forania de cada uma.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {semForania.map((p) => (
              <LinhaParoquia key={p.id} paroquia={p} nomes={nomes} />
            ))}
          </ul>
        </section>
      )}

      {ativas.map((f) => (
        <CartaoForania
          key={f.id}
          forania={f}
          paroquias={paroquias.filter((p) => p.forania === f.nome).sort(ordenarPar)}
          todas={paroquias}
          nomes={nomes}
        />
      ))}

      {excluidas.length > 0 && (
        <section className="vidro border-dashed p-5">
          <h2 className="font-serif text-lg text-slate-600">Foranias excluídas ({excluidas.length})</h2>
          <p className="text-sm text-slate-500">Estão ocultas, mas continuam guardadas. Clique em Restaurar para voltar.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {excluidas.map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2.5">
                <p className="flex-1 font-medium text-slate-600">Forania {f.nome}</p>
                <form action={restaurarForania}>
                  <input type="hidden" name="id" value={f.id} />
                  <button className={BTN_PEQ}>
                    <RotateCcw className="h-4 w-4" /> Restaurar
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CartaoForania({ forania, paroquias, todas, nomes }: { forania: Forania; paroquias: Par[]; todas: Par[]; nomes: string[] }) {
  const [modo, setModo] = useState<'ver' | 'renomear' | 'excluir'>('ver');
  const [estadoNome, acaoNome, pendenteNome] = useActionState(renomearForania, undefined);
  const [estadoExc, acaoExc, pendenteExc] = useActionState(excluirForania, undefined);
  const [estadoAdd, acaoAdd, pendenteAdd] = useActionState(moverParaForania, undefined);
  useEffect(() => {
    if (estadoNome?.ok) setModo('ver');
  }, [estadoNome]);

  const capelas = paroquias.reduce((n, p) => n + p.capelas, 0);
  const outras = todas.filter((p) => p.forania !== forania.nome).sort(ordenarPar);
  const destinos = nomes.filter((n) => n !== forania.nome);

  return (
    <section className="vidro p-5">
      {modo === 'renomear' ? (
        <form action={acaoNome} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={forania.id} />
          <label className="block flex-1">
            <span className="mb-1 block text-xs font-medium text-slate-500">Nome da forania (sem a palavra “Forania”)</span>
            <input name="novo" className="campo" defaultValue={forania.nome} required minLength={3} maxLength={120} autoFocus />
          </label>
          <button className="btn btn-ouro" disabled={pendenteNome}>
            {pendenteNome ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Salvar
          </button>
          <button type="button" className="btn btn-sec" onClick={() => setModo('ver')}>
            <X className="h-4 w-4" /> Cancelar
          </button>
          {estadoNome && !estadoNome.ok && <p className="w-full text-sm text-red-700">{estadoNome.msg}</p>}
        </form>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1">
            <h2 className="font-serif text-lg text-azul-900">Forania {forania.nome}</h2>
            <p className="text-sm text-slate-500">
              {paroquias.length} {paroquias.length === 1 ? 'paróquia' : 'paróquias'} · {capelas} {capelas === 1 ? 'capela' : 'capelas'}
            </p>
            {estadoNome?.ok && <p className="text-xs text-pinho-600">{estadoNome.msg}</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN_PEQ} onClick={() => setModo('renomear')}>
              <Pencil className="h-4 w-4" /> Renomear
            </button>
            <button type="button" className={`${BTN_PEQ} text-red-700`} onClick={() => setModo(modo === 'excluir' ? 'ver' : 'excluir')}>
              <Trash2 className="h-4 w-4" /> Excluir
            </button>
          </div>
        </div>
      )}

      {modo === 'excluir' && (
        <form
          action={acaoExc}
          className="mt-3 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3"
          onSubmit={(e) => {
            if (!confirm(`Excluir a Forania ${forania.nome}? Ela fica oculta e pode ser restaurada depois.`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={forania.id} />
          {paroquias.length > 0 ? (
            <label className="block">
              <span className="mb-1 block text-sm text-red-800">
                Esta forania tem {paroquias.length} {paroquias.length === 1 ? 'paróquia' : 'paróquias'}. Para qual forania elas vão (com as
                capelas)?
              </span>
              <select name="destino" className="campo" defaultValue="" required>
                <option value="" disabled>
                  Escolha a forania de destino…
                </option>
                {destinos.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-sm text-red-800">Esta forania não tem paróquias.</p>
          )}
          {estadoExc && !estadoExc.ok && <p className="text-sm text-red-700">{estadoExc.msg}</p>}
          <div className="flex gap-2">
            <button className="btn bg-red-600 text-white hover:bg-red-700" disabled={pendenteExc}>
              {pendenteExc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Excluir forania
            </button>
            <button type="button" className="btn btn-sec" onClick={() => setModo('ver')}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
        {paroquias.map((p) => (
          <LinhaParoquia key={p.id} paroquia={p} nomes={nomes} />
        ))}
        {!paroquias.length && <li className="py-2 text-sm text-slate-500">Nenhuma paróquia ainda.</li>}
      </ul>

      {outras.length > 0 && (
        <form action={acaoAdd} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="forania" value={forania.nome} />
          <select name="paroquia_id" className="campo flex-1" defaultValue="" required>
            <option value="" disabled>
              Trazer outra paróquia para esta forania…
            </option>
            {outras.map((p) => (
              <option key={p.id} value={p.id}>
                {p.cidade} – {p.nome} (hoje: {p.forania ?? 'sem forania'})
              </option>
            ))}
          </select>
          <button className="btn btn-sec" disabled={pendenteAdd}>
            {pendenteAdd ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar
          </button>
          {estadoAdd && !estadoAdd.ok && <p className="w-full text-sm text-red-700">{estadoAdd.msg}</p>}
        </form>
      )}
    </section>
  );
}

function LinhaParoquia({ paroquia: p, nomes }: { paroquia: Par; nomes: string[] }) {
  const [estado, acao, pendente] = useActionState(moverParaForania, undefined);
  const valida = p.forania && nomes.includes(p.forania);
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{p.nome}</p>
        <p className="text-xs text-slate-500">
          {p.cidade} · {p.capelas} {p.capelas === 1 ? 'capela' : 'capelas'}
        </p>
        {estado && !estado.ok && <p className="text-xs text-red-700">{estado.msg}</p>}
      </div>
      <form action={acao} className="flex items-center gap-2">
        <input type="hidden" name="paroquia_id" value={p.id} />
        <select
          name="forania"
          className="campo w-64 py-1.5"
          defaultValue={valida ? p.forania! : ''}
          aria-label={`Forania da ${p.nome}`}
          onChange={(e) => {
            if (e.target.value && e.target.value !== p.forania) e.target.form?.requestSubmit();
          }}
        >
          {!valida && <option value="">Escolha a forania…</option>}
          {nomes.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        {pendente && <Loader2 className="h-4 w-4 animate-spin text-slate-500" />}
      </form>
    </li>
  );
}

function NovaForania() {
  const [aberto, setAberto] = useState(false);
  const [estado, acao, pendente] = useActionState(criarForania, undefined);
  useEffect(() => {
    if (estado?.ok) setAberto(false);
  }, [estado]);

  if (!aberto) {
    return (
      <div className="flex items-center gap-3">
        {estado?.ok && <span className="text-xs text-pinho-600">{estado.msg}</span>}
        <button type="button" className="btn btn-ouro" onClick={() => setAberto(true)}>
          <Plus className="h-4 w-4" /> Nova forania
        </button>
      </div>
    );
  }
  return (
    <form action={acao} className="flex w-full flex-wrap items-end gap-2 rounded-xl border border-azul-200 bg-azul-50 p-3">
      <label className="block flex-1">
        <span className="mb-1 block text-xs font-medium text-slate-500">Nome da nova forania (sem a palavra “Forania”)</span>
        <input name="nome" className="campo" required minLength={3} maxLength={120} autoFocus />
      </label>
      <button className="btn btn-ouro" disabled={pendente}>
        {pendente ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Criar
      </button>
      <button type="button" className="btn btn-sec" onClick={() => setAberto(false)}>
        Cancelar
      </button>
      {estado && !estado.ok && <p className="w-full text-sm text-red-700">{estado.msg}</p>}
    </form>
  );
}
