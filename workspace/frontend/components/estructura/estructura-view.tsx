'use client';

/**
 * Openews T-1088: «Estructura de la redacción». Read-only view of the newsroom chain (design by @diseno,
 * entregables/diseno/estructura-redaccion): the 7 parts in order, each part's agents (from config/v2/agentes.json),
 * runs since 00:00 Argentina time and the state of each agent's last run. Data comes from scripts/v2/estructura.js
 * (served by scripts/vista.js on 127.0.0.1:3010) through the /openews-estructura rewrite in next.config.mjs.
 */

import * as React from 'react';
import { cn } from '@/lib/utils';

export const ESTRUCTURA_API = '/openews-estructura/api/estructura';

type Estado = 'en_curso' | 'bien' | 'error' | 'sin_datos' | null;
interface Agente {
  rol: string; runtime: string | null; modelo: string | null; rutinaCadaMinutos: number | null;
  vueltasHoy: number | null; ultima: { inicio: string | null; fin: string | null; tarea: string | null } | null;
  estado: Estado; error: string | null; prompt: string; enCanal: boolean;
}
interface Parte {
  id: string; nombre: string; objetivo: string; sale: string; canal?: string; persona?: string; fueraDeLinea?: boolean;
  agentes: Agente[]; vueltasHoy: number | null; estado: Estado;
}
interface Datos { generado: string; desde: string; partes: Parte[]; sinParte: string[] }

const COLOR: Record<string, string> = {
  en_curso: 'bg-blue-500', bien: 'bg-emerald-500', error: 'bg-red-500', sin_datos: 'bg-muted-foreground/40',
};
const TEXTO: Record<string, string> = { en_curso: 'trabajando', bien: 'al día', error: 'falló la última vuelta', sin_datos: 'sin datos' };

const hora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

function Punto({ estado, persona }: { estado: Estado; persona?: boolean }) {
  if (persona) return <span className="inline-block size-2.5 shrink-0 bg-foreground" aria-label="lo hace Gastón" />;
  return <span className={cn('inline-block size-2.5 shrink-0 rounded-full', COLOR[estado || 'sin_datos'])} aria-label={TEXTO[estado || 'sin_datos']} />;
}

export function EstructuraView() {
  const [datos, setDatos] = React.useState<Datos | null>(null);
  const [falla, setFalla] = React.useState<string | null>(null);
  const [parteId, setParteId] = React.useState<string | null>(null);
  const [rol, setRol] = React.useState<string | null>(null);

  React.useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      try {
        const r = await fetch(ESTRUCTURA_API, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (vivo) { setDatos(d); setFalla(null); }
      } catch (e) {
        if (vivo) setFalla(e instanceof Error ? e.message : String(e));
      }
    };
    cargar();
    const id = setInterval(cargar, 30000);
    return () => { vivo = false; clearInterval(id); };
  }, []);

  const parte = datos?.partes.find((p) => p.id === parteId) || null;
  const agente = parte?.agentes.find((a) => a.rol === rol) || null;
  const linea = datos?.partes.filter((p) => !p.fueraDeLinea) || [];
  const fuera = datos?.partes.filter((p) => p.fueraDeLinea) || [];

  return (
    <div className="flex h-full min-h-0 bg-background">
      <div className="min-w-0 flex-1 overflow-auto p-6">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">Estructura de la redacción</h1>
            <p className="text-sm text-muted-foreground">Cómo sale una noticia, de los buscadores a la publicación. Solo lectura.</p>
          </div>
          <p className="text-xs text-muted-foreground">
            {falla ? <span className="text-red-600">No se pudieron leer los datos ({falla})</span> : datos ? `Vueltas desde 00:00 ART · actualizado ${hora(datos.generado)}` : 'Cargando…'}
          </p>
        </div>

        {parte ? (
          <SeccionAbierta parte={parte} rol={rol} onAgente={setRol} onVolver={() => { setParteId(null); setRol(null); }} />
        ) : (
          <>
            <ol className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
              {linea.map((p, i) => <TarjetaParte key={p.id} parte={p} paso={i + 1} onClick={() => setParteId(p.id)} />)}
            </ol>
            {fuera.length > 0 && (
              <div className="mt-6">
                <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Fuera de la línea</h2>
                <ol className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
                  {fuera.map((p) => <TarjetaParte key={p.id} parte={p} onClick={() => setParteId(p.id)} />)}
                </ol>
              </div>
            )}
            {datos && datos.sinParte.length > 0 && (
              <p className="mt-4 text-xs text-amber-600">En agentes.json pero sin parte asignada: {datos.sinParte.join(', ')}</p>
            )}
          </>
        )}
      </div>
      {agente && <PanelAgente agente={agente} onCerrar={() => setRol(null)} />}
    </div>
  );
}

function TarjetaParte({ parte, paso, onClick }: { parte: Parte; paso?: number; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex h-full w-full flex-col gap-2 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent">
        <div className="flex items-center gap-2">
          {paso && <span className="flex size-5 items-center justify-center rounded-full bg-muted text-[11px] font-medium">{paso}</span>}
          <span className="font-medium">{parte.nombre}</span>
          <span className="ml-auto"><Punto estado={parte.estado} persona={!!parte.persona} /></span>
        </div>
        <p className="text-xs text-muted-foreground">{parte.objetivo}</p>
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <span>{parte.persona ? parte.persona : `${parte.agentes.length} agente${parte.agentes.length === 1 ? '' : 's'}`}</span>
          {parte.vueltasHoy !== null && <span>{parte.vueltasHoy} vueltas hoy</span>}
        </div>
        <p className="text-xs"><span className="text-muted-foreground">Sale:</span> {parte.sale}</p>
      </button>
    </li>
  );
}

function TarjetaAgente({ a, activo, onClick }: { a: Agente; activo: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('flex w-56 flex-col gap-1 rounded-lg border bg-card p-3 text-left hover:bg-accent', activo && 'ring-2 ring-primary')}>
      <div className="flex items-center gap-2"><Punto estado={a.estado} /><span className="font-medium">{a.rol}</span></div>
      <span className="text-xs text-muted-foreground">{a.runtime || '—'} · {a.modelo || '—'}</span>
      <span className="text-xs">{a.vueltasHoy === null ? 'sin vueltas registradas' : `${a.vueltasHoy} vueltas hoy`}</span>
      <span className="text-xs text-muted-foreground">Última: {hora(a.ultima?.inicio)} · {TEXTO[a.estado || 'sin_datos']}</span>
    </button>
  );
}

function SeccionAbierta({ parte, rol, onAgente, onVolver }: { parte: Parte; rol: string | null; onAgente: (r: string) => void; onVolver: () => void }) {
  const enCanal = parte.agentes.filter((a) => a.enCanal);
  const solos = parte.agentes.filter((a) => !a.enCanal);
  return (
    <div>
      <button type="button" onClick={onVolver} className="mb-3 text-sm text-muted-foreground hover:text-foreground">← Todas las partes</button>
      <h2 className="text-base font-semibold">{parte.nombre}</h2>
      <p className="mb-4 text-sm text-muted-foreground">{parte.objetivo} · Sale: {parte.sale}</p>
      {parte.persona && <p className="text-sm">Esta parte la hace {parte.persona} en el Inbox.</p>}
      <div className="flex flex-wrap items-start gap-3">
        {enCanal.length > 0 && (
          <div className="rounded-xl border-2 border-dashed p-3">
            <p className="mb-2 text-xs text-muted-foreground">Canal: {parte.canal}</p>
            <div className="flex flex-wrap gap-3">{enCanal.map((a) => <TarjetaAgente key={a.rol} a={a} activo={rol === a.rol} onClick={() => onAgente(a.rol)} />)}</div>
          </div>
        )}
        {solos.map((a) => <TarjetaAgente key={a.rol} a={a} activo={rol === a.rol} onClick={() => onAgente(a.rol)} />)}
      </div>
    </div>
  );
}

function PanelAgente({ agente: a, onCerrar }: { agente: Agente; onCerrar: () => void }) {
  const filas: [string, string][] = [
    ['Estado', TEXTO[a.estado || 'sin_datos']],
    ['Runtime', a.runtime || '—'],
    ['Modelo', a.modelo || '—'],
    ['Rutina', a.rutinaCadaMinutos ? `cada ${a.rutinaCadaMinutos} min` : 'despierta por mensajes'],
    ['Vueltas hoy', a.vueltasHoy === null ? '—' : String(a.vueltasHoy)],
    ['Última vuelta', `${hora(a.ultima?.inicio)}${a.ultima?.fin ? ` → ${hora(a.ultima.fin)}` : ' (en curso)'}`],
    ['Tarea', a.ultima?.tarea || '—'],
    ['Prompt', a.prompt],
    ['Config', `config/v2/agentes.json → rol «${a.rol}»`],
  ];
  return (
    <aside className="w-full max-w-sm shrink-0 overflow-auto border-l bg-card p-5 max-md:fixed max-md:inset-0 max-md:z-50 max-md:max-w-none">
      <div className="mb-4 flex items-center gap-2">
        <Punto estado={a.estado} />
        <h3 className="font-semibold">{a.rol}</h3>
        <button type="button" onClick={onCerrar} className="ml-auto text-sm text-muted-foreground hover:text-foreground" aria-label="Cerrar">✕</button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
        {filas.map(([k, v]) => (
          <React.Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words font-mono text-xs leading-5">{v}</dd></React.Fragment>
        ))}
      </dl>
      {a.error && <p className="mt-4 text-xs text-amber-600">Sin datos de vueltas: {a.error}</p>}
    </aside>
  );
}
