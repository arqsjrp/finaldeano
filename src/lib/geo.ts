// Geocodificação (OpenStreetMap / Nominatim) de locais sem coordenada. Somente servidor.
import { db } from './db';

const LIMITE = { latMin: -21.6, latMax: -19.9, lngMin: -50.4, lngMax: -48.6 };
const dentro = (lat: number, lng: number) =>
  lat > LIMITE.latMin && lat < LIMITE.latMax && lng > LIMITE.lngMin && lng < LIMITE.lngMax;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function buscar(q: string): Promise<{ lat: number; lng: number } | null> {
  const qs = new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'br' });
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
      headers: { 'User-Agent': 'natal-paroquias-arquidiocese-sjrp/1.0' },
      cache: 'no-store',
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j[0]) return null;
    const lat = Number(j[0].lat), lng = Number(j[0].lon);
    return dentro(lat, lng) ? { lat, lng } : null;
  } catch {
    return null;
  }
}

/** Geocodifica até `max` locais da paróquia (e capelas) que têm endereço mas não têm coordenada. */
export async function geocodificarParoquia(paroquiaId: number, max = 8): Promise<void> {
  const { data } = await db()
    .from('locais')
    .select('id,nome,cidade,endereco')
    .or(`id.eq.${paroquiaId},paroquia_id.eq.${paroquiaId}`)
    .is('lat', null)
    .neq('endereco', '')
    .limit(max);
  for (const l of data ?? []) {
    const cidade = ['Talhados', 'Engenheiro Schmitt'].includes(l.cidade) ? 'São José do Rio Preto' : l.cidade;
    const rua = String(l.endereco).replace(/n[º°o]\.?\s*/gi, '').replace(/\d{2}\.?\d{3}-?\d{2,3}/g, '');
    let r = await buscar(`${rua}, ${cidade}, SP`);
    if (!r) {
      await espera(1100);
      r = await buscar(`${l.nome}, ${cidade}, SP`);
    }
    if (r) await db().from('locais').update({ lat: r.lat, lng: r.lng, geo_aprox: false }).eq('id', l.id);
    await espera(1100);
  }
}
