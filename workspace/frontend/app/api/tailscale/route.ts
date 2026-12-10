import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The dashboard binds only to loopback. Tailscale Serve supplies these
 * identity headers after authenticating the remote device; never expose this
 * endpoint through a proxy that accepts caller-supplied Tailscale headers.
 */
export async function GET(request: NextRequest) {
  const owner = process.env.OPENAGENTS_TAILSCALE_OWNER;
  const root = process.env.OPENAGENTS_LOCAL_ROOT;
  if (!owner || !root || request.headers.get('tailscale-user-login') !== owner) {
    return new NextResponse('Accede con tu cuenta de Tailscale.', { status: 403 });
  }
  const workspace = request.nextUrl.searchParams.get('workspace') || 'v2';
  if (workspace !== 'v2' && workspace !== 'original') {
    return new NextResponse('Workspace desconocido.', { status: 404 });
  }
  try {
    const file = workspace === 'v2' ? 'runtime/v2/openagents.json' : 'runtime/openagents.json';
    const config = JSON.parse(await readFile(path.join(root, file), 'utf8'));
    if (!config.slug || !config.token) throw new Error('Workspace sin configurar');
    // Relative Location preserves the actual HTTPS origin behind Serve.
    const destination = `/${encodeURIComponent(config.slug)}?token=${encodeURIComponent(config.token)}`;
    return new NextResponse(null, {
      status: 303,
      headers: { Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  } catch {
    return new NextResponse('Workspace no disponible.', { status: 503 });
  }
}
