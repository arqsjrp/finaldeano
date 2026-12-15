// Datas das missas e links para agenda (Google Agenda e arquivo .ics para iPhone/Android/Outlook).
import { DATAS, NOME_DIA, type Dia, type Evento } from './config';

/** Início da missa no horário de Brasília. */
export function inicioMissa(evento: Evento, dia: Dia, hora: string): Date {
  return new Date(`${DATAS[evento][dia]}T${hora}:00-03:00`);
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

type DadosAgenda = {
  evento: Evento;
  dia: Dia;
  hora: string;
  local: string;
  endereco: string;
  cidade: string;
  observacao?: string;
};

function textos(d: DadosAgenda) {
  const ini = inicioMissa(d.evento, d.dia, d.hora);
  const fim = new Date(ini.getTime() + 60 * 60 * 1000);
  const titulo = `Missa – ${NOME_DIA[d.evento][d.dia]} – ${d.local}`;
  const onde = [d.endereco, d.cidade, 'SP'].filter(Boolean).join(', ');
  const descricao = [d.observacao, 'Horário informado pela paróquia. Em caso de dúvida, confirme com a secretaria paroquial.']
    .filter(Boolean)
    .join('\n');
  return { ini, fim, titulo, onde, descricao };
}

export function linkGoogleAgenda(d: DadosAgenda): string {
  const t = textos(d);
  const qs = new URLSearchParams({
    action: 'TEMPLATE',
    text: t.titulo,
    dates: `${utc(t.ini)}/${utc(t.fim)}`,
    details: t.descricao,
    location: t.onde,
    ctz: 'America/Sao_Paulo',
  });
  return `https://calendar.google.com/calendar/render?${qs}`;
}

const escIcs = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

export function baixarIcs(d: DadosAgenda) {
  const t = textos(d);
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Arquidiocese SJRP//Missas de Natal e Ano Novo//PT',
    'BEGIN:VEVENT',
    `UID:${utc(t.ini)}-${Math.random().toString(36).slice(2)}@finaldeano`,
    `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(t.ini)}`,
    `DTEND:${utc(t.fim)}`,
    `SUMMARY:${escIcs(t.titulo)}`,
    `LOCATION:${escIcs(t.onde)}`,
    `DESCRIPTION:${escIcs(t.descricao)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escIcs(t.titulo)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'missa.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
