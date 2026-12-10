import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFile } from 'node:fs/promises';
import { GET } from './route';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

function request(login?: string, workspace = 'v2') {
  return new NextRequest(`https://device.example/api/tailscale?workspace=${workspace}`, {
    headers: login ? { 'tailscale-user-login': login } : {},
  });
}

function configure() {
  vi.stubEnv('OPENAGENTS_TAILSCALE_OWNER', 'owner@example.com');
  vi.stubEnv('OPENAGENTS_LOCAL_ROOT', '/news');
}

describe('Tailscale workspace entry', () => {
  it('is disabled unless explicitly configured', async () => {
    vi.stubEnv('OPENAGENTS_TAILSCALE_OWNER', '');
    expect((await GET(request('owner@example.com'))).status).toBe(403);
    expect(readFile).not.toHaveBeenCalled();
  });

  it.each([undefined, 'another@example.com'])('rejects a missing or different identity: %s', async login => {
    configure();
    expect((await GET(request(login))).status).toBe(403);
    expect(readFile).not.toHaveBeenCalled();
  });

  it('rejects arbitrary config paths', async () => {
    configure();
    expect((await GET(request('owner@example.com', '../../other'))).status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
  });

  it.each([
    ['v2', '/news/runtime/v2/openagents.json'],
    ['original', '/news/runtime/openagents.json'],
  ])('opens only the configured %s workspace without caching credentials', async (workspace, file) => {
    configure();
    vi.mocked(readFile).mockResolvedValue(JSON.stringify({ slug: 'news', token: 'test&token' }));
    const response = await GET(request('owner@example.com', workspace));
    expect(readFile).toHaveBeenCalledWith(file, 'utf8');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/news?token=test%26token');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('does not expose config errors or paths', async () => {
    configure();
    vi.mocked(readFile).mockRejectedValue(new Error('private path'));
    const response = await GET(request('owner@example.com'));
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('Workspace no disponible.');
  });
});
