'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MapPin, Pencil, Plus, Search, X } from 'lucide-react';
import { normalizar } from '@/lib/util';
import { criarCapela, salvarCapela } from '../actions';

type Local = { id: number; nome: string; cidade: string; forania: string | null; endereco: string };
type Paroquia = Local & { capelas: Local[] };

export default function GerenciarLocais({ paroquias, semParoquia }: { paroquias: Paroquia[]; semParoquia: Local[] }) {
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<number | null>(null);

  const filtradas = useMemo(() => {
    const t = normalizar(busca.trim());
    if (!t) return paroquias;
    const termos = t.split(/\s+/);
    return paroquias.filter((p) => {
      const alvo = normalizar(`${p.nome} ${p.cidade} ${p.forania ?? ''} ${p.capelas.map((c) => c.nome).join(' ')}`);
      return termos.every((x) => alvo.includes(x));
    });
  }, [busca, paroquias]);

  const opcoes = useMemo(
    () => [...paroquias].sort((a, b) => a.cidade.localeCompare(b.cidade, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR')),
    [paroquias],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          className="campo pl-9"
          placeholder="Buscar paróquia, capela, cidade ou forania"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </label>

      {semParoquia.length > 0 && !busca && (
        <section className="vidro border-vinho-200 p-5">
          <h2 className="font-serif text-lg text-vinho-600">Capelas sem paróquia ({semParoquia.length})</h2>
          <p className="text-sm text-slate-500">Escolha a paróquia de cada uma.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {semParoquia.map((c) => (
              <LinhaCapela
                key={c.id}
                capela={c}
                paroquiaId={null}
                opcoes={opcoes}
                editando={editando === c.id}
                onEditar={() => setEditando(c.id)}
                onFechar={() => setEditando(null)}
              />
            ))}
          </ul>
        </section>
      )}

      <p className="text-sm text-slate-500">
        {filtradas.length} {filtradas.length === 1 ? 'paróquia' : 'paróquias'}
      </p>

      {filtradas.map((p) => (
        <section key={p.id} className="vidro p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-azul-900">{p.nome}</h2>
              <p className="text-sm text-slate-500">
                {p.cidade} · Forania {p.forania}
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {p.capelas.length} {p.capelas.length === 1 ? 'capela' : 'capelas'}
            </span>
          </div>

          <ul className="mt-3 divide-y divide-slate-100">
            {p.capelas.map((c) => (
              <LinhaCapela
                key={c.id}
                capela={c}
                paroquiaId={p.id}
                opcoes={opcoes}
                editando={editando === c.id}
                onEditar={() => setEditando(c.id)}
                onFechar={() => setEditando(null)}
              />
            ))}
            {!p.capelas.length && <li className="py-2 text-sm text-slate-500">Nenhuma capela.</li>}
          </ul>

          <NovaCapela paroquiaId={p.id} />
        </section>
      ))}
    </div>
  );
}

function LinhaCapela({
  capela,
  paroquiaId,
  opcoes,
  editando,
  onEditar,
  onFechar,
}: {
  capela: Local;
  paroquiaId: number | null;
  opcoes: Paroquia[];
  editando: boolean;
  onEditar: () => void;
  onFechar: () => void;
}) {
  const [estado, acao, pendente] = useActionState(salvarCapela, undefined);
  useEffect(() => {
    if (estado?.ok) onFechar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  if (!editando) {
    return (
      <li className="flex items-start gap-3 py-2.5">
        <span className="mt-0.5 rounded-full bg-vinho-50 px-2 py-0.5 text-xs font-semibold text-vinho-600">Capela</span>
        <div className="flex-1">
          <p className="font-medium">{capela.nome}</p>
          <p className="flex items-center gap-1 text-xs text-slate-500">
            <MapPin className="h-3 w-3" /> {capela.endereco || <em>sem endereço (não aparece no mapa)</em>}
          </p>
          {estado?.ok && <p className="text-xs text-pinho-600">{estado.msg}</p>}
        </div>
        <button type="button" className="btn btn-sec px-3 py-1.5" onClick={onEditar}>
          <Pencil className="h-4 w-4" /> Editar
        </button>
      </li>
    );
  }

  return (
    <li className="py-3">
      <form action={acao} className="space-y-2 rounded-xl border border-azul-200 bg-azul-50 p-3">
        <input type="hidden" name="id" value={capela.id} />
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Nome da capela</span>
            <input name="nome" className="campo" defaultValue={capela.nome} required minLength={3} maxLength={200} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Endereço (opcional)</span>
            <input name="endereco" className="campo" defaultValue={capela.endereco} maxLength={300} placeholder="Rua, número – bairro" />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Paróquia a que pertence</span>
          <select name="paroquia_id" className="campo" defaultValue={paroquiaId ?? ''} required>
            <option value="" disabled>
              Escolha a paróquia…
            </option>
            {opcoes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.cidade} – {p.nome}
              </option>
            ))}
          </select>
        </label>
        {estado && !estado.ok && <p className="text-sm text-red-700">{estado.msg}</p>}
        <div className="flex gap-2">
          <button className="btn btn-ouro" disabled={pendente}>
            {pendente ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Salvar
          </button>
          <button type="button" className="btn btn-sec" onClick={onFechar}>
            <X className="h-4 w-4" /> Cancelar
          </button>
        </div>
      </form>
    </li>
  );
}

function NovaCapela({ paroquiaId }: { paroquiaId: number }) {
  const [aberto, setAberto] = useState(false);
  const [estado, acao, pendente] = useActionState(criarCapela, undefined);
  useEffect(() => {
    if (estado?.ok) setAberto(false);
  }, [estado]);

  if (!aberto) {
    return (
      <div className="mt-2 flex items-center gap-3">
        <button type="button" className="text-sm font-medium text-azul-700 hover:underline" onClick={() => setAberto(true)}>
          <Plus className="mr-1 inline h-4 w-4" />
          Adicionar capela
        </button>
        {estado?.ok && <span className="text-xs text-pinho-600">{estado.msg}</span>}
      </div>
    );
  }

  return (
    <form action={acao} className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <input type="hidden" name="paroquia_id" value={paroquiaId} />
      <div className="grid gap-2 sm:grid-cols-2">
        <input name="nome" className="campo" placeholder="Nome da capela" required minLength={3} maxLength={200} autoFocus />
        <input name="endereco" className="campo" placeholder="Endereço (opcional)" maxLength={300} />
      </div>
      {estado && !estado.ok && <p className="text-sm text-red-700">{estado.msg}</p>}
      <div className="flex gap-2">
        <button className="btn btn-ouro" disabled={pendente}>
          {pendente ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Cadastrar
        </button>
        <button type="button" className="btn btn-sec" onClick={() => setAberto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
