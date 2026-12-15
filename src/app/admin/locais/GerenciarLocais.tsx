'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MapPin, Pencil, Phone, Plus, RotateCcw, Search, Trash2, Unlink, X } from 'lucide-react';
import { normalizar } from '@/lib/util';
import BotaoConfirmar from '../BotaoConfirmar';
import { criarCapela, desativarLocal, removerDaParoquia, restaurarLocal, salvarCapela, salvarParoquia } from '../actions';

export type LocalAdmin = {
  id: number;
  tipo: 'paroquia' | 'capela';
  nome: string;
  cidade: string;
  forania: string | null;
  endereco: string;
  telefone: string;
  paroquia_id: number | null;
};
type Paroquia = LocalAdmin & { capelas: LocalAdmin[] };

const BTN_PEQ = 'btn btn-sec px-3 py-1.5';

export default function GerenciarLocais({
  paroquias,
  semParoquia,
  excluidos,
  foranias,
}: {
  paroquias: Paroquia[];
  semParoquia: LocalAdmin[];
  excluidos: LocalAdmin[];
  foranias: string[];
}) {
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
  const nomeParoquia = (id: number | null) => paroquias.find((p) => p.id === id)?.nome;

  const linhaCapela = (c: LocalAdmin, paroquiaId: number | null) => (
    <LinhaCapela
      key={c.id}
      capela={c}
      paroquiaId={paroquiaId}
      opcoes={opcoes}
      editando={editando === c.id}
      onEditar={() => setEditando(c.id)}
      onFechar={() => setEditando(null)}
    />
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
          <p className="text-sm text-slate-500">Clique em Editar e escolha a paróquia de cada uma.</p>
          <ul className="mt-3 divide-y divide-slate-100">{semParoquia.map((c) => linhaCapela(c, null))}</ul>
        </section>
      )}

      <p className="text-sm text-slate-500">
        {filtradas.length} {filtradas.length === 1 ? 'paróquia' : 'paróquias'}
      </p>

      {filtradas.map((p) => (
        <section key={p.id} className="vidro p-5">
          <CabecalhoParoquia
            paroquia={p}
            foranias={foranias}
            editando={editando === p.id}
            onEditar={() => setEditando(p.id)}
            onFechar={() => setEditando(null)}
          />
          <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
            {p.capelas.map((c) => linhaCapela(c, p.id))}
            {!p.capelas.length && <li className="py-2 text-sm text-slate-500">Nenhuma capela.</li>}
          </ul>
          <NovaCapela paroquiaId={p.id} />
        </section>
      ))}

      {excluidos.length > 0 && !busca && (
        <section className="vidro border-dashed p-5">
          <h2 className="font-serif text-lg text-slate-600">Excluídos ({excluidos.length})</h2>
          <p className="text-sm text-slate-500">Estão ocultos no site e no formulário, mas continuam guardados. Clique em Restaurar para voltar.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {excluidos.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Etiqueta tipo={l.tipo} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-600">{l.nome}</p>
                  <p className="text-xs text-slate-500">
                    {l.cidade}
                    {l.tipo === 'capela' && nomeParoquia(l.paroquia_id) && ` · ${nomeParoquia(l.paroquia_id)}`}
                  </p>
                </div>
                <form action={restaurarLocal}>
                  <input type="hidden" name="id" value={l.id} />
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

function Etiqueta({ tipo }: { tipo: 'paroquia' | 'capela' }) {
  return tipo === 'paroquia' ? (
    <span className="rounded-full bg-azul-50 px-2 py-0.5 text-xs font-semibold text-azul-700">Paróquia</span>
  ) : (
    <span className="rounded-full bg-vinho-50 px-2 py-0.5 text-xs font-semibold text-vinho-600">Capela</span>
  );
}

function CabecalhoParoquia({
  paroquia: p,
  foranias,
  editando,
  onEditar,
  onFechar,
}: {
  paroquia: Paroquia;
  foranias: string[];
  editando: boolean;
  onEditar: () => void;
  onFechar: () => void;
}) {
  const [estado, acao, pendente] = useActionState(salvarParoquia, undefined);
  useEffect(() => {
    if (estado?.ok) onFechar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  if (editando) {
    return (
      <form action={acao} className="space-y-2 rounded-xl border border-azul-200 bg-azul-50 p-3">
        <input type="hidden" name="id" value={p.id} />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Nome da paróquia</span>
          <input name="nome" className="campo" defaultValue={p.nome} required minLength={3} maxLength={200} />
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Cidade</span>
            <input name="cidade" className="campo" defaultValue={p.cidade} required maxLength={100} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-500">Forania</span>
            <select name="forania" className="campo" defaultValue={p.forania ?? ''}>
              {foranias.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-500">Endereço (opcional)</span>
            <input name="endereco" className="campo" defaultValue={p.endereco} maxLength={300} placeholder="Rua, número – bairro" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Telefone</span>
            <input name="telefone" className="campo" defaultValue={p.telefone} maxLength={60} />
          </label>
        </div>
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
    );
  }

  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-bold text-azul-900">{p.nome}</h2>
        <p className="text-sm text-slate-500">
          {p.cidade} · Forania {p.forania} · {p.capelas.length} {p.capelas.length === 1 ? 'capela' : 'capelas'}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-slate-500">
          <span className="flex items-center gap-1">
            <MapPin className="h-3 w-3" /> {p.endereco || <em>sem endereço</em>}
          </span>
          {p.telefone && (
            <span className="flex items-center gap-1">
              <Phone className="h-3 w-3" /> {p.telefone}
            </span>
          )}
        </p>
        {estado?.ok && <p className="text-xs text-pinho-600">{estado.msg}</p>}
      </div>
      <div className="flex gap-2">
        <button type="button" className={BTN_PEQ} onClick={onEditar}>
          <Pencil className="h-4 w-4" /> Editar
        </button>
        <BotaoConfirmar
          acao={desativarLocal}
          campos={{ id: p.id }}
          className={`${BTN_PEQ} text-red-700`}
          mensagem={`Excluir a ${p.nome}?\n\nEla e as capelas dela deixam de aparecer no site e no formulário. Nada é apagado: dá para restaurar na seção "Excluídos", no fim da página.`}
        >
          <Trash2 className="h-4 w-4" /> Excluir
        </BotaoConfirmar>
      </div>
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
  capela: LocalAdmin;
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
      <li className="flex flex-wrap items-start gap-3 py-2.5">
        <span className="mt-0.5">
          <Etiqueta tipo="capela" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{capela.nome}</p>
          <p className="flex items-center gap-1 text-xs text-slate-500">
            <MapPin className="h-3 w-3" /> {capela.endereco || <em>sem endereço (não aparece no mapa)</em>}
          </p>
          {estado?.ok && <p className="text-xs text-pinho-600">{estado.msg}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_PEQ} onClick={onEditar}>
            <Pencil className="h-4 w-4" /> Editar
          </button>
          {paroquiaId !== null && (
            <BotaoConfirmar
              acao={removerDaParoquia}
              campos={{ id: capela.id }}
              className={BTN_PEQ}
              mensagem={`Tirar a ${capela.nome} desta paróquia?\n\nEla vai para "Capelas sem paróquia" e os horários dela saem do site.`}
            >
              <Unlink className="h-4 w-4" /> Tirar da paróquia
            </BotaoConfirmar>
          )}
          <BotaoConfirmar
            acao={desativarLocal}
            campos={{ id: capela.id }}
            className={`${BTN_PEQ} text-red-700`}
            mensagem={`Excluir a ${capela.nome}?\n\nEla deixa de aparecer no site e no formulário. Nada é apagado: dá para restaurar na seção "Excluídos", no fim da página.`}
          >
            <Trash2 className="h-4 w-4" /> Excluir
          </BotaoConfirmar>
        </div>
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
