'use client';

/**
 * Openews T-1088: «Estructura de la redacción». Read-only view of the newsroom chain (design by @diseno,
 * entregables/diseno/estructura-redaccion): the 7 parts in order, each part's agents (from config/v2/agentes.json),
 * runs since 00:00 Argentina time and the state of each agent's last run. Data comes from scripts/v2/estructura.js
 * (served by scripts/vista.js on 127.0.0.1:3010) through the /openews-estructura rewrite in next.config.mjs.
 */

import * as React from 'react';
import { ChevronRight, CircleCheck, CircleDashed, CircleMinus, CircleX, User, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const ESTRUCTURA_API = '/openews-estructura/api/estructura';

type Estado = 'en_curso' | 'bien' | 'error' | 'sin_datos' | null;
interface Agente {
  rol: string; runtime: string | null; modelo: string | null; rutinaCadaMinutos: number | null;
  vueltasHoy: number | null; ultima: { inicio: string | null; fin: string | null; tarea: string | null; motivo?: string | null } | null;
  estado: Estado; error: string | null; prompt: string; enCanal: boolean;
  publicados?: { hoy: number; ultimo: string | null } | null;
}
interface Parte {
  id: string; nombre: string; objetivo: string; sale: string; canal?: string; persona?: string; fueraDeLinea?: boolean;
  agentes: Agente[]; vueltasHoy: number | null; estado: Estado;
  motivo?: { rol: string; inicio: string | null; texto: string } | null;
  publicadosHoy?: { hoy: number; ultimo: string | null; porRed?: { red: string; nombre: string; hoy: number; ultimo: string | null }[] } | null;
  esperan?: { rol: string; n: number; texto: string }[];
}

/** What goes into and comes out of each agent (design v3-seccion). */
const FLUJO: Record<string, [string, string]> = {
  'buscador-x': ['cuentas de X', 'fuentes al día'], 'buscador-web': ['sitios', 'fuentes al día'], 'buscador-registros': ['registros oficiales', 'fuentes al día'],
  'detective-x': ['posteos de X', 'bosquejo de noticia'], 'detective-web': ['páginas web', 'bosquejo de noticia'],
  'detective-registros': ['Boletín y registros', 'bosquejo de noticia'], 'detective-medios': ['portales', 'bosquejo de noticia'],
  editor: ['bosquejos de los detectives', 'noticia final'], auditor: ['noticia final', 'veredicto'],
  guionista: ['noticia aprobada', 'guion'], 'editor-guion': ['guion', 'guion revisado'], semanal: ['noticias de la semana', 'video semanal'],
  publicador: ['reel aprobado', 'hora de salida y respuestas'], comentarios: ['comentarios', 'respuestas'],
  reparador: ['fallas de errores-sistema', 'arreglo'], armador: ['pedidos de armado', 'cambio armado'],
};
interface Datos { generado: string; desde: string; partes: Parte[]; sinParte: string[] }

// Each state has its own word and icon shape, so it reads without relying on color.
const ESTADO = {
  error: { texto: 'Falló', Icono: CircleX, color: 'text-red-600 dark:text-red-400' },
  bien: { texto: 'Al día', Icono: CircleCheck, color: 'text-emerald-700 dark:text-emerald-400' },
  en_curso: { texto: 'Trabajando', Icono: CircleDashed, color: 'text-blue-600 dark:text-blue-400' },
  sin_datos: { texto: 'Sin datos', Icono: CircleMinus, color: 'text-muted-foreground' },
} as const;
const TEXTO_PANEL: Record<string, string> = { en_curso: 'Trabajando', bien: 'Al día', error: 'Falló la última vuelta', sin_datos: 'Sin datos' };

const ZONA = 'America/Argentina/Buenos_Aires';
const hora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—';
const soloHora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const vueltas = (n: number) => `${n} ${n === 1 ? 'vuelta' : 'vueltas'} hoy`;

function EstadoMarca({ estado, className }: { estado: Estado; className?: string }) {
  const e = ESTADO[estado || 'sin_datos'];
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium', e.color, className)}>
      <e.Icono className="size-3.5 shrink-0" aria-hidden />
      {e.texto}
    </span>
  );
}

function Persona({ nombre }: { nombre: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
      <User className="size-3.5 shrink-0" aria-hidden />
      {nombre}
    </span>
  );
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
            <p className="text-sm text-muted-foreground">Cómo sale una noticia, de los buscadores a la publicación. Abrí una etapa para ver sus agentes; tocá un agente para editar su prompt o su configuración.</p>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {falla ? <span className="text-red-600 dark:text-red-400">No se pudieron leer los datos ({falla})</span> : datos ? (
              <>
                <span className="max-sm:block">Desde 00:00 ART</span>
                <span className="sm:before:mx-1.5 sm:before:content-['·']" />
                <span className="max-sm:block">Actualizado {soloHora(datos.generado)}</span>
              </>
            ) : 'Cargando…'}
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
          {paso && <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium tabular-nums">{paso}</span>}
          <span className="min-w-0 font-medium">{parte.nombre}</span>
          <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden />
        </div>
        {parte.persona ? <Persona nombre={parte.persona} /> : <EstadoMarca estado={parte.estado} />}
        <p className="text-xs text-muted-foreground">{parte.objetivo}</p>
        {parte.estado === 'error' && parte.motivo && (
          <p className="line-clamp-3 text-xs text-red-700 dark:text-red-300"><span className="font-medium">{parte.motivo.rol}, {hora(parte.motivo.inicio)}:</span> {parte.motivo.texto}</p>
        )}
        {(() => { const n = (parte.esperan || []).reduce((t, x) => t + x.n, 0); return parte.esperan?.length ? <p className={cn('text-xs tabular-nums', n ? 'font-medium' : 'text-muted-foreground')}>{n} {n === 1 ? 'espera' : 'esperan'}</p> : null; })()}
        {parte.publicadosHoy && <p className="text-xs tabular-nums">{parte.publicadosHoy.hoy} reels publicados hoy · último {hora(parte.publicadosHoy.ultimo)}</p>}
        {/* T-1127: por red, con data.reels.redes */}
        {parte.publicadosHoy?.porRed?.length ? <p className="text-xs tabular-nums text-muted-foreground">{parte.publicadosHoy.porRed.map((r) => `${r.nombre} ${r.hoy}`).join(' · ')}</p> : null}
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
          {!parte.persona && <span>{`${parte.agentes.length} agente${parte.agentes.length === 1 ? '' : 's'}`}</span>}
          {parte.vueltasHoy !== null && <span>{vueltas(parte.vueltasHoy)}</span>}
        </div>
        <p className="text-xs"><span className="text-muted-foreground">Sale:</span> {parte.sale}</p>
      </button>
    </li>
  );
}

function TarjetaAgente({ a, activo, onClick }: { a: Agente; activo: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('flex w-56 flex-col gap-1 rounded-lg border bg-card p-3 text-left hover:bg-accent', activo && 'ring-2 ring-primary')}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate font-medium">{a.rol}</span>
        <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden />
      </div>
      <EstadoMarca estado={a.estado} />
      <span className="text-xs text-muted-foreground">{a.runtime || '—'} · {a.modelo || '—'}</span>
      <span className="text-xs tabular-nums">{a.vueltasHoy === null ? 'Sin vueltas registradas' : vueltas(a.vueltasHoy)}</span>
      <span className="text-xs text-muted-foreground tabular-nums">Última: {hora(a.ultima?.inicio)}</span>
      {FLUJO[a.rol] && (
        <span className="mt-1 border-t pt-1 text-xs"><span className="text-muted-foreground">Entra:</span> {FLUJO[a.rol][0]}<br /><span className="text-muted-foreground">Sale:</span> {FLUJO[a.rol][1]}</span>
      )}
      {a.estado === 'error' && a.ultima?.motivo && <span className="line-clamp-2 text-xs text-red-700 dark:text-red-300">{a.ultima.motivo}</span>}
      {a.publicados && <span className="text-xs tabular-nums">{a.publicados.hoy} reels publicados hoy</span>}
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
      <p className="mb-2 text-sm text-muted-foreground">{parte.objetivo} · Sale: {parte.sale}</p>
      {parte.estado === 'error' && parte.motivo && (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          Falló la última vuelta de {parte.motivo.rol} ({hora(parte.motivo.inicio)}): {parte.motivo.texto}
        </p>
      )}
      {parte.esperan && parte.esperan.length > 0 && (
        <ul className="mb-4 space-y-0.5 text-sm">
          {parte.esperan.map((x) => <li key={x.rol + x.texto} className="tabular-nums"><span className="font-semibold">{x.n}</span> {x.texto} <span className="text-muted-foreground">· {x.rol}</span></li>)}
        </ul>
      )}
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

type Pestaña = 'prompt' | 'config' | 'vueltas';
interface Guardado { ok: boolean; subido?: boolean; sha?: string | null; mensaje?: string; hora?: string; historial?: string | null; error?: string | null; sinCambios?: boolean }
interface Vuelta { hora: string; tipo: string; titulo: string; enlace?: string | null }

function PanelAgente({ agente: a, onCerrar }: { agente: Agente; onCerrar: () => void }) {
  const [pestaña, setPestaña] = React.useState<Pestaña>('prompt');
  const [orig, setOrig] = React.useState<{ prompt: string; config: string } | null>(null);
  const [texto, setTexto] = React.useState<{ prompt: string; config: string }>({ prompt: '', config: '' });
  const [cargaFalla, setCargaFalla] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);
  const [res, setRes] = React.useState<Guardado | null>(null);
  const [lista, setLista] = React.useState<Vuelta[] | null>(null);
  const [verTodas, setVerTodas] = React.useState(false);

  React.useEffect(() => {
    let vivo = true;
    setOrig(null); setRes(null); setCargaFalla(null); setLista(null); setVerTodas(false);
    fetch(`/openews-estructura/api/estructura/agente?rol=${encodeURIComponent(a.rol)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (!vivo) return;
        const o = { prompt: d.prompt || '', config: JSON.stringify(d.config, null, 2) };
        setOrig(o); setTexto(o);
      })
      .catch((e) => vivo && setCargaFalla(String(e.message || e)));
    fetch(`/openews-estructura/api/estructura/vueltas?rol=${encodeURIComponent(a.rol)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => vivo && setLista(d.items || []))
      .catch(() => vivo && setLista([]));
    return () => { vivo = false; };
  }, [a.rol]);

  const editable = pestaña === 'prompt' || pestaña === 'config';
  const k: 'prompt' | 'config' = pestaña === 'config' ? 'config' : 'prompt';
  const cambiado = !!orig && editable && texto[k] !== orig[k];
  let jsonError: string | null = null;
  if (pestaña === 'config' && orig) {
    try { const o = JSON.parse(texto.config); if (o?.rol !== a.rol) jsonError = `El "rol" tiene que seguir siendo "${a.rol}"`; } catch (e) { jsonError = `JSON inválido: ${e instanceof Error ? e.message : e}`; }
  }

  const guardar = async () => {
    if (!editable || !cambiado || jsonError) return;
    setGuardando(true); setRes(null);
    try {
      const r = await fetch('/api/openews-estructura/guardar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rol: a.rol, tipo: k, contenido: texto[k] }),
      });
      const d: Guardado = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
      setRes(d);
      if (d.ok && orig) {
        const v = k === 'prompt' && !texto.prompt.endsWith('\n') ? `${texto.prompt}\n` : texto[k];
        setOrig({ ...orig, [k]: v }); setTexto((t) => ({ ...t, [k]: v }));
      }
    } catch (e) {
      setRes({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally { setGuardando(false); }
  };

  const e = ESTADO[a.estado || 'sin_datos'];
  const pestañas: [Pestaña, string][] = [['prompt', 'Prompt'], ['config', 'Configuración'], ['vueltas', 'Vueltas de hoy']];
  const visibles = lista ? (verTodas ? lista : lista.slice(0, 4)) : [];
  return (
    <aside className="relative flex w-full max-w-xl shrink-0 flex-col border-l bg-card max-md:fixed max-md:inset-0 max-md:z-50 max-md:max-w-none">
      <div className="border-b p-5 pb-3">
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-md border bg-background text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" aria-hidden />
        </button>
        <h3 className="min-h-6 pr-12 font-semibold leading-6">{a.rol}</h3>
        <p className="text-xs text-muted-foreground">{a.runtime || '—'} · {a.modelo || '—'} · {a.rutinaCadaMinutos ? `cada ${a.rutinaCadaMinutos} min` : 'despierta por mensajes'}</p>
        <div className={cn('mt-2 flex items-start gap-1.5 text-sm font-medium', e.color)}>
          <e.Icono className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{TEXTO_PANEL[a.estado || 'sin_datos']} · {hora(a.ultima?.inicio)}</span>
        </div>
        {a.estado === 'error' && (
          <p className="mt-1 break-words text-sm leading-5"><span className="text-muted-foreground">Qué pasó: </span>{a.ultima?.motivo || 'Sin detalle registrado'}</p>
        )}
        {a.error && <p className="mt-1 text-xs text-amber-600">Sin datos de vueltas: {a.error}</p>}
        <div role="tablist" className="mt-3 flex gap-1">
          {pestañas.map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={pestaña === k} onClick={() => setPestaña(k)}
              className={cn('rounded-md px-3 py-1.5 text-sm', pestaña === k ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {k === 'vueltas' ? `${t}${a.vueltasHoy !== null ? ` (${a.vueltasHoy})` : ''}` : t}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-5">
        {cargaFalla && editable && <p className="text-sm text-red-600">No se pudo leer el agente ({cargaFalla})</p>}
        {editable && !orig && !cargaFalla && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {editable && orig && (
          <>
            <p className="mb-2 font-mono text-xs text-muted-foreground">{pestaña === 'prompt' ? a.prompt : `config/v2/agentes.json → rol «${a.rol}»`}</p>
            <textarea
              aria-label={pestaña === 'prompt' ? 'Prompt' : 'Configuración'}
              spellCheck={false}
              value={texto[k]}
              onChange={(ev) => { const v = ev.target.value; setTexto((t) => ({ ...t, [k]: v })); setRes(null); }}
              className="h-[55vh] w-full resize-y rounded-md border bg-background p-3 font-mono text-xs leading-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {jsonError && <p className="mt-1 text-xs text-red-600">{jsonError}. No se puede guardar así.</p>}
          </>
        )}
        {pestaña === 'vueltas' && (
          <div>
            <p className="mb-3 text-xs text-muted-foreground">Lo que generó desde 00:00 ART, lo más nuevo arriba.</p>
            {lista === null ? <p className="text-sm text-muted-foreground">Cargando…</p> : lista.length === 0 ? (
              <p className="text-sm text-muted-foreground">{a.vueltasHoy ? `${vueltas(a.vueltasHoy)}, sin piezas registradas.` : 'Todavía no generó nada hoy.'}</p>
            ) : (
              <ol className="divide-y text-sm">
                {visibles.map((v, i) => (
                  <li key={i} className="flex gap-3 py-2">
                    <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{soloHora(v.hora)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="mr-1.5 text-xs text-muted-foreground">{v.tipo}</span>
                      {v.enlace ? <a href={v.enlace} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{v.titulo}</a> : v.titulo}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {lista && lista.length > 4 && !verTodas && (
              <button type="button" onClick={() => setVerTodas(true)} className="mt-2 text-sm text-primary hover:underline">Ver las {lista.length}</button>
            )}
          </div>
        )}
      </div>

      {editable && orig && (
        <div className="flex flex-wrap items-center gap-3 border-t p-4 text-xs">
          <div className="min-w-0 flex-1" aria-live="polite">
            {guardando ? <span className="text-muted-foreground">Guardando y subiendo…</span>
              : res?.ok ? (
                <span className="text-emerald-700 dark:text-emerald-400">
                  {res.sinCambios ? 'Sin cambios' : <>✓ Guardado · subido · {res.hora ? soloHora(res.hora) : ''} · <span className="text-foreground">{res.mensaje}</span>{res.historial && <> · <a href={res.historial} target="_blank" rel="noreferrer" className="underline">Historial</a></>}</>}
                </span>
              ) : res ? <span className="text-red-600">No se guardó: {res.error}</span>
              : cambiado ? <span className="text-orange-600">● Cambios sin guardar</span>
              : <span className="text-muted-foreground">Guardar hace commit y push con tu nombre.</span>}
          </div>
          <button type="button" disabled={!cambiado || guardando} onClick={() => { setTexto((t) => ({ ...t, [k]: orig[k] })); setRes(null); }}
            className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-40">Descartar</button>
          <button type="button" disabled={!cambiado || guardando || !!jsonError} onClick={guardar}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-40">Guardar</button>
        </div>
      )}
    </aside>
  );
}
