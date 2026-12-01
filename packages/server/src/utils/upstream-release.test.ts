import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNewerStable } from './upstream-release.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('isNewerStable', () => {
  it('compares stable release components numerically', () => {
    expect(isNewerStable('v2.38.1', '2.38.1')).toBe(false);
    expect(isNewerStable('v2.38.10', '2.38.2')).toBe(true);
    expect(isNewerStable('v2.38.1', '2.39.0')).toBe(false);
    expect(isNewerStable('v3.0.0', '2.38.1')).toBe(true);
    expect(isNewerStable('2026.11.30-nightly', '2.38.1')).toBe(false);
  });
});

describe('upstreamNotice', () => {
  it('looks up the latest release once in the background', async () => {
    vi.resetModules();
    vi.stubEnv('GRENDOW_UPSTREAM_NOTICE', 'true');
    const fetch = vi.fn(async () => Response.json({ tag_name: 'v2.39.0' }));
    vi.stubGlobal('fetch', fetch);
    const { upstreamNotice } = await import('./upstream-release.js');

    expect(upstreamNotice('v2.38.1', '2.38.1')).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(upstreamNotice('2.38.1-grendow.1', '2.38.1')).toBeUndefined();
    expect(upstreamNotice('2.38.1-grendow.1', '2.38.1')).toBeUndefined();

    await vi.waitFor(() =>
      expect(upstreamNotice('2.38.1-grendow.1', '2.38.1')).toContain('v2.39.0')
    );
    expect(upstreamNotice('2.39.0-grendow.1', '2.39.0')).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.stubEnv('GRENDOW_UPSTREAM_NOTICE', 'false');
    expect(upstreamNotice('2.38.1-grendow.1', '2.38.1')).toBeUndefined();
  });
});
