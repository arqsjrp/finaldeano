'use client';

import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { escaparHtml } from '@/lib/util';

export type PontoMapa = {
  id: number;
  lat: number;
  lng: number;
  nome: string;
  tipo: 'paroquia' | 'capela';
  subtitulo: string;
  horarios: { rotulo: string; transmitida: boolean }[];
  comoChegar: string;
};

type Props = {
  pontos: PontoMapa[];
  selecionado: number | null;
  onSelecionar: (id: number) => void;
  posicao: { lat: number; lng: number } | null;
  visivel: boolean;
};

const CENTRO: [number, number] = [-20.81, -49.38]; // São José do Rio Preto

function popupHtml(p: PontoMapa): string {
  const hs = p.horarios
    .map(
      (h) =>
        `<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:8px;background:#eef3fd;color:#0c3a96;border:1px solid #b7cbf6;font-weight:600;font-size:12px">${escaparHtml(h.rotulo)}${h.transmitida ? ' 📡' : ''}</span>`,
    )
    .join('');
  return `<div style="min-width:200px;font-family:inherit">
    <div style="font-size:11px;color:${p.tipo === 'paroquia' ? '#1151d3' : '#8e1b1f'};font-weight:600;text-transform:uppercase;letter-spacing:.08em">${p.tipo === 'paroquia' ? 'Paróquia' : 'Capela'}</div>
    <div style="font-weight:700;font-size:15px;margin:2px 0;color:#202f5b">${escaparHtml(p.nome)}</div>
    <div style="font-size:12px;color:#64748b;margin-bottom:6px">${escaparHtml(p.subtitulo)}</div>
    <div>${hs}</div>
    <div style="margin-top:8px;display:flex;gap:10px">
      <a href="${escaparHtml(p.comoChegar)}" target="_blank" rel="noopener noreferrer" style="color:#1151d3;font-weight:600;font-size:13px">Como chegar →</a>
      <a href="#local-${p.id}" data-ver-lista="${p.id}" style="color:#475569;font-size:13px">Ver detalhes</a>
    </div>
  </div>`;
}

export default function Mapa({ pontos, selecionado, onSelecionar, posicao, visivel }: Props) {
  const divRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<Leaflet.Map | null>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const grupoRef = useRef<Leaflet.MarkerClusterGroup | null>(null);
  const marcadoresRef = useRef(new Map<number, Leaflet.Marker>());
  const voceRef = useRef<Leaflet.CircleMarker | null>(null);
  const onSelRef = useRef(onSelecionar);
  onSelRef.current = onSelecionar;
  const pronto = useRef<Promise<void> | null>(null);

  // cria o mapa uma vez
  useEffect(() => {
    let cancelado = false;
    pronto.current = (async () => {
      const L = (await import('leaflet')).default;
      (window as unknown as { L: typeof Leaflet }).L = L;
      await import('leaflet.markercluster');
      if (cancelado || !divRef.current || mapaRef.current) return;
      LRef.current = L;
      const mapa = L.map(divRef.current, { zoomControl: true, scrollWheelZoom: true }).setView(CENTRO, 11);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        maxZoom: 19,
        subdomains: 'abcd',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
      }).addTo(mapa);
      const grupo = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 45 });
      mapa.addLayer(grupo);
      mapaRef.current = mapa;
      grupoRef.current = grupo;
    })();
    return () => {
      cancelado = true;
      mapaRef.current?.remove();
      mapaRef.current = null;
    };
  }, []);

  // atualiza os pinos quando os filtros mudam
  useEffect(() => {
    let ativo = true;
    pronto.current?.then(() => {
      const L = LRef.current, mapa = mapaRef.current, grupo = grupoRef.current;
      if (!ativo || !L || !mapa || !grupo) return;
      grupo.clearLayers();
      marcadoresRef.current.clear();
      for (const p of pontos) {
        const icone = L.divIcon({
          className: '',
          html: `<div class="pino ${p.tipo === 'capela' ? 'pino-capela' : ''}"><span>${p.tipo === 'paroquia' ? '⛪' : '✝'}</span></div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 34],
          popupAnchor: [0, -30],
        });
        const m = L.marker([p.lat, p.lng], { icon: icone, title: p.nome });
        m.bindPopup(popupHtml(p));
        m.on('click', () => onSelRef.current(p.id));
        grupo.addLayer(m);
        marcadoresRef.current.set(p.id, m);
      }
      if (pontos.length) {
        const limites = L.latLngBounds(pontos.map((p) => [p.lat, p.lng] as [number, number]));
        mapa.fitBounds(limites.pad(0.1), { maxZoom: 15 });
      }
    });
    return () => {
      ativo = false;
    };
  }, [pontos]);

  // destaca o local escolhido na lista
  useEffect(() => {
    if (selecionado === null) return;
    pronto.current?.then(() => {
      const m = marcadoresRef.current.get(selecionado);
      const grupo = grupoRef.current;
      if (!m || !grupo) return;
      grupo.zoomToShowLayer(m, () => m.openPopup());
    });
  }, [selecionado]);

  // posição do usuário
  useEffect(() => {
    pronto.current?.then(() => {
      const L = LRef.current, mapa = mapaRef.current;
      if (!L || !mapa) return;
      voceRef.current?.remove();
      if (posicao) {
        voceRef.current = L.circleMarker([posicao.lat, posicao.lng], {
          radius: 9,
          color: '#fff',
          weight: 3,
          fillColor: '#38bdf8',
          fillOpacity: 1,
        })
          .bindTooltip('Você está aqui')
          .addTo(mapa);
      }
    });
  }, [posicao]);

  // no celular o mapa fica escondido; ao aparecer precisa recalcular o tamanho
  useEffect(() => {
    if (visivel) setTimeout(() => mapaRef.current?.invalidateSize(), 50);
  }, [visivel]);

  // "Ver detalhes" no popup rola até o card
  useEffect(() => {
    const el = divRef.current;
    if (!el) return;
    const clique = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('[data-ver-lista]');
      if (!a) return;
      e.preventDefault();
      const id = Number(a.getAttribute('data-ver-lista'));
      window.dispatchEvent(new CustomEvent('ver-lista', { detail: id }));
    };
    el.addEventListener('click', clique);
    return () => el.removeEventListener('click', clique);
  }, []);

  return <div ref={divRef} className="h-full w-full" />;
}
