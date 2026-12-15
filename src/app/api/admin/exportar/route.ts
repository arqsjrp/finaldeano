import { NextResponse } from 'next/server';
import { eAdmin } from '@/lib/admin-auth';
import { DATAS, NOME_DIA, NOME_EVENTO, type Evento } from '@/lib/config';
import { horariosPublicos } from '@/lib/dados';
import { MARCADORES } from '@/lib/tipos';

// Planilha (CSV que abre direto no Excel) com os horários publicados.
// ?evento=natal | ano_novo | todos
export async function GET(req: Request) {
  if (!(await eAdmin())) return NextResponse.json({ erro: 'não autorizado' }, { status: 401 });
  const pedido = new URL(req.url).searchParams.get('evento') ?? 'todos';
  const eventos: Evento[] = pedido === 'natal' || pedido === 'ano_novo' ? [pedido] : ['natal', 'ano_novo'];

  const linhas = (await Promise.all(eventos.map((e) => horariosPublicos(e)))).flat();
  linhas.sort(
    (a, b) =>
      (a.local.forania ?? '').localeCompare(b.local.forania ?? '', 'pt-BR') ||
      a.local.cidade.localeCompare(b.local.cidade, 'pt-BR') ||
      a.paroquia.nome.localeCompare(b.paroquia.nome, 'pt-BR') ||
      a.local.nome.localeCompare(b.local.nome, 'pt-BR') ||
      `${a.evento}${a.dia}${a.hora}`.localeCompare(`${b.evento}${b.dia}${b.hora}`),
  );

  const cab = ['Forania', 'Cidade', 'Paróquia', 'Local', 'Tipo', 'Endereço', 'Celebração', 'Dia', 'Data', 'Hora', 'Transmitida', 'Link', 'Marcadores', 'Observação'];
  const cel = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const fmtData = (iso: string) => iso.split('-').reverse().join('/');
  const corpo = linhas.map((h) =>
    [
      h.local.forania ?? '',
      h.local.cidade,
      h.paroquia.nome,
      h.local.nome,
      h.local.tipo === 'paroquia' ? 'Matriz' : 'Capela',
      h.local.endereco,
      NOME_EVENTO[h.evento],
      NOME_DIA[h.evento][h.dia],
      fmtData(DATAS[h.evento][h.dia]),
      h.hora,
      h.transmitida ? 'Sim' : 'Não',
      h.link_transmissao,
      h.marcadores.map((m) => MARCADORES[m] ?? m).join(', '),
      h.observacao,
    ]
      .map(cel)
      .join(';'),
  );
  // BOM + ";" para o Excel em português abrir com acentos e colunas certas
  const csv = '\uFEFF' + [cab.map(cel).join(';'), ...corpo].join('\r\n');
  const nome = `horarios-${pedido}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nome}"`,
      'Cache-Control': 'no-store',
    },
  });
}
