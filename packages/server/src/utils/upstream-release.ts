const RELEASE_URL =
  'https://api.github.com/repos/Viren070/AIOStreams/releases/latest';
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;
const FORK_TAG = /^\d+\.\d+\.\d+-grendow\.[1-9]\d*$/;
const SIX_HOURS = 6 * 60 * 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

let latest: string | undefined;
let nextCheck = 0;
let checking = false;

export function isNewerStable(candidate: string, base: string): boolean {
  const versions = [candidate, base].map((version) =>
    VERSION.exec(version)?.slice(1).map(Number)
  );
  const [available, current] = versions;
  if (!available || !current) return false;

  const firstDifference = available.findIndex((part, i) => part !== current[i]);
  return (
    firstDifference >= 0 &&
    available[firstDifference] > current[firstDifference]
  );
}

async function checkUpstream(): Promise<void> {
  checking = true;
  try {
    const response = await fetch(RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error('GitHub release lookup failed');
    const release = (await response.json()) as { tag_name?: unknown };
    if (
      typeof release.tag_name !== 'string' ||
      !VERSION.test(release.tag_name)
    ) {
      throw new Error('Unexpected GitHub stable release tag');
    }
    latest = release.tag_name;
    nextCheck = Date.now() + SIX_HOURS;
  } catch {
    latest = undefined;
    nextCheck = Date.now() + FIFTEEN_MINUTES;
  } finally {
    checking = false;
  }
}

/** Read the last successful lookup. Stream requests never wait for GitHub. */
export function upstreamNotice(tag: string, base: string): string | undefined {
  if (
    process.env.GRENDOW_UPSTREAM_NOTICE === 'false' ||
    !FORK_TAG.test(tag) ||
    !VERSION.test(base)
  ) {
    return undefined;
  }
  if (!checking && Date.now() >= nextCheck) void checkUpstream();
  if (latest && isNewerStable(latest, base)) {
    return (
      'AIOStreams upstream ' +
      latest +
      ' disponible (base v' +
      base.replace(/^v/, '') +
      ')'
    );
  }
}
