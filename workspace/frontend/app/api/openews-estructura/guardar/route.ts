/**
 * Openews T-1110: «Guardar» of the agent panel in the «Estructura» view. The dashboard is reached only through
 * Cloudflare Access (Google login), which adds the signed Cf-Access-Jwt-Assertion header. This route verifies that JWT
 * (RS256 against the team's certs, audience CF_ACCESS_AUD, not expired) and only then forwards the body to
 * scripts/vista.js /api/estructura/guardar with the internal token (OPENEWS_ESTRUCTURA_TOKEN). Without a valid Access
 * identity, or without the env configured, it never saves. vista.js (:3010) rejects saves that lack the token.
 */
import { createPublicKey, createVerify } from 'node:crypto';

export const dynamic = 'force-dynamic';

type Jwk = { kid: string; kty: string; n: string; e: string };
let certs: { t: number; keys: Jwk[] } | null = null;

async function claves(equipo: string): Promise<Jwk[]> {
  if (certs && Date.now() - certs.t < 3600e3) return certs.keys;
  const r = await fetch(`${equipo}/cdn-cgi/access/certs`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`certs HTTP ${r.status}`);
  certs = { t: Date.now(), keys: (await r.json()).keys || [] };
  return certs.keys;
}

const b64 = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** The Access identity (email) of a valid JWT, or null. */
async function identidad(jwt: string | null): Promise<string | null> {
  const dominio = (process.env.CF_ACCESS_TEAM_DOMAIN || '').trim().replace(/\/$/, '');
  const aud = (process.env.CF_ACCESS_AUD || '').trim();
  if (!jwt || !dominio || !aud) return null;
  const equipo = dominio.startsWith('http') ? dominio : `https://${dominio}`;
  const partes = jwt.split('.');
  if (partes.length !== 3) return null;
  try {
    const cab = JSON.parse(b64(partes[0]).toString('utf-8'));
    if (cab.alg !== 'RS256') return null;
    const jwk = (await claves(equipo)).find((k) => k.kid === cab.kid);
    if (!jwk) return null;
    const v = createVerify('RSA-SHA256');
    v.update(`${partes[0]}.${partes[1]}`);
    if (!v.verify(createPublicKey({ key: jwk, format: 'jwk' }), b64(partes[2]))) return null;
    const c = JSON.parse(b64(partes[1]).toString('utf-8'));
    const auds = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!auds.includes(aud) || c.iss !== equipo || !(c.exp * 1000 > Date.now())) return null;
    return c.email || c.sub || null;
  } catch {
    return null;
  }
}

function cookie(req: Request, nombre: string): string | null {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export async function POST(req: Request) {
  const jwt = req.headers.get('cf-access-jwt-assertion') || cookie(req, 'CF_Authorization');
  const quien = await identidad(jwt);
  const token = process.env.OPENEWS_ESTRUCTURA_TOKEN;
  if (!quien || !token) {
    return Response.json({ ok: false, error: 'Guardar pide el login de Google del panel' }, { status: 403 });
  }
  const cuerpo = await req.text();
  if (cuerpo.length > 400000) return Response.json({ ok: false, error: 'demasiado grande' }, { status: 413 });
  const destino = `${process.env.OPENEWS_ESTRUCTURA_URL || 'http://127.0.0.1:3010'}/api/estructura/guardar`;
  try {
    const r = await fetch(destino, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Openews-Token': token, 'X-Openews-Quien': quien },
      body: cuerpo,
      cache: 'no-store',
    });
    const texto = await r.text();
    return new Response(texto, { status: r.status, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return Response.json({ ok: false, error: `no responde el guardado (${e instanceof Error ? e.message : e})` }, { status: 502 });
  }
}
