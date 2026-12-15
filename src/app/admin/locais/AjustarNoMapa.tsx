'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, Loader2, MapPin, Search, X } from 'lucide-react';
import { salvarPosicao } from '../actions';

const CENTRO: [number, number] = [-20.81, -49.38];

type Alvo = { id: number; nome: string; cidade: string; endereco: string; lat: number | null; lng: number | null; referencia?: { lat: number; lng: number } | null };

/** Janela com mapa: arraste o pino (ou toque no mapa) até a igreja e salve. */
export default function AjustarNoMapa({ alvo, onFechar }: { alvo: Alvo; onFechar: () => void }) {
  const div = useRef<HTMLDivElement>(null);
  const marcador = useRef<Leaflet.Marker | null>(null);
  const mapa = useRef<Leaflet.Map | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(alvo.lat && alvo.lng ? { lat: alvo.lat, lng: alvo.lng } : null);
  const [busca, setBusca] = useState([alvo.endereco, alvo.cidade].filter(Boolean).join(', '));
  const [buscando, setBuscando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelado || !div.current) return;
      const inicio = pos ?? alvo.referencia ?? { lat: CENTRO[0], lng: CENTRO[1] };
      const m = L.map(div.current).setView([inicio.lat, inicio.lng], pos ? 17 : alvo.referencia ? 15 : 11);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">colaboradores do OpenStreetMap</a>',
      }).addTo(m);
      const icone = L.divIcon({ className: '', html: '<div class="pino"><span>⛪</span></div>', iconSize: [34, 34], iconAnchor: [17, 34] });
      const mk = L.marker([inicio.lat, inicio.lng], { draggable: true, icon: icone }).addTo(m);
      mk.on('dragend', () => {
        const p = mk.getLatLng();
        setPos({ lat: p.lat, lng: p.lng });
      });
      m.on('click', (e: Leaflet.LeafletMouseEvent) => {
        mk.setLatLng(e.latlng);
        setPos({ lat: e.latlng.lat, lng: e.latlng.lng });
      });
      marcador.current = mk;
      mapa.current = m;
    })();
    return () => {
      cancelado = true;
      mapa.current?.remove();
      mapa.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function buscar() {
    if (busca.trim().length < 3) return;
    setBuscando(true);
    setMsg(null);
    try {
      const qs = new URLSearchParams({ q: `${busca}, SP`, format: 'jsonv2', limit: '1', countrycodes: 'br' });
      const r = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, { headers: { 'Accept-Language': 'pt-BR' } });
      const j = await r.json();
      if (!j[0]) {
        setMsg({ ok: false, texto: 'Endereço não encontrado. Arraste o pino até o local.' });
        return;
      }
      const p = { lat: Number(j[0].lat), lng: Number(j[0].lon) };
      marcador.current?.setLatLng([p.lat, p.lng]);
      mapa.current?.setView([p.lat, p.lng], 17);
      setPos(p);
    } catch {
      setMsg({ ok: false, texto: 'Não foi possível buscar agora.' });
    } finally {
      setBuscando(false);
    }
  }

  async function salvar() {
    if (!pos) return;
    setSalvando(true);
    const r = await salvarPosicao(alvo.id, pos.lat, pos.lng);
    setSalvando(false);
    setMsg({ ok: r.ok, texto: r.msg });
    if (r.ok) setTimeout(onFechar, 700);
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-dvh w-full max-w-3xl flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-200 p-4">
          <MapPin className="mt-0.5 h-5 w-5 text-azul-500" />
          <div className="flex-1">
            <h2 className="font-semibold text-azul-900">{alvo.nome}</h2>
            <p className="text-xs text-slate-500">Arraste o pino até a porta da igreja, ou toque no mapa. Depois clique em Salvar.</p>
          </div>
          <button type="button" className="rounded-lg p-1.5 hover:bg-slate-100" onClick={onFechar} aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex gap-2 p-3">
          <input
            className="campo flex-1"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), buscar())}
            placeholder="Buscar endereço"
          />
          <button type="button" className="btn btn-sec" onClick={buscar} disabled={buscando}>
            {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Buscar
          </button>
        </div>
        <div ref={div} className="h-[55dvh] w-full sm:h-[60vh]" />
        <div className="flex flex-wrap items-center gap-2 p-3">
          {msg && <p className={`flex-1 text-sm ${msg.ok ? 'text-pinho-600' : 'text-red-700'}`}>{msg.texto}</p>}
          {!msg && <p className="flex-1 text-xs text-slate-500">{pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : 'Posição ainda não definida'}</p>}
          <button type="button" className="btn btn-sec" onClick={onFechar}>
            Cancelar
          </button>
          <button type="button" className="btn btn-ouro" onClick={salvar} disabled={!pos || salvando}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Salvar posição
          </button>
        </div>
      </div>
    </div>
  );
}
