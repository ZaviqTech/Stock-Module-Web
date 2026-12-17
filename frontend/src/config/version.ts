// Central version configuration for Stock Manager Client (Desktop & Android)

export const APP_VERSION = '1.0.0';

/**
 * Parses a semantic version string (e.g. '1.0.0', 'v1.2.3') into numeric parts.
 */
export function parseVersion(versionStr: string): number[] {
  if (!versionStr) return [0, 0, 0];
  const clean = String(versionStr).replace(/^[^\d]*/, '').trim();
  const parts = clean.split('.').map((p) => {
    const matched = p.match(/^\d+/);
    return matched ? parseInt(matched[0], 10) : 0;
  });
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

/**
 * Returns:
 *   1 if v1 > v2
 *  -1 if v1 < v2
 *   0 if v1 === v2
 */
export function compareVersions(v1: string, v2: string): number {
  const p1 = parseVersion(v1);
  const p2 = parseVersion(v2);

  for (let i = 0; i < 3; i++) {
    if (p1[i] > p2[i]) return 1;
    if (p1[i] < p2[i]) return -1;
  }
  return 0;
}

/**
 * Returns true if the client app version meets or exceeds the minimum required version.
 */
export function isAppVersionCompatible(clientVersion: string, minRequiredVersion: string): boolean {
  if (!minRequiredVersion) return true;
  return compareVersions(clientVersion, minRequiredVersion) >= 0;
}
