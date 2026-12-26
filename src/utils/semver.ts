/**
 * Small, dependency-free semantic version helpers.
 *
 * Not a full semver implementation: it covers the subset VibeCheck needs
 * (engine checks, range sanity checks and version comparisons).
 */

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseVersion(input: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    input.trim(),
  );
  if (!match) return null;
  return {
    major: Number.parseInt(match[1]!, 10),
    minor: Number.parseInt(match[2]!, 10),
    patch: Number.parseInt(match[3]!, 10),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) return diff < 0 ? -1 : 1;
      continue;
    }
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

/** Compare two semantic versions. Returns -1, 0 or 1 (null when unparsable). */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  if (left.major !== right.major) return left.major < right.major ? -1 : 1;
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1;
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

const TAG_NAMES = new Set([
  'latest',
  'next',
  'beta',
  'alpha',
  'rc',
  'canary',
  'stable',
  'experimental',
]);
const PROTOCOL_PREFIXES = [
  'workspace:',
  'file:',
  'link:',
  'git+',
  'git:',
  'http:',
  'https:',
  'npm:',
  'github:',
  'gitlab:',
  'bitbucket:',
  'gist:',
  'portal:',
  'patch:',
];

/**
 * Loose validity check for a dependency range as written in package.json.
 * Used to catch typos like `"^18.2"` (fine) versus `"1.2.3.4"` or `"react"`.
 */
export function looksLikeValidRange(range: string): boolean {
  const trimmed = range.trim();
  if (trimmed === '') return false;
  if (trimmed === '*' || trimmed.toLowerCase() === 'x') return true;
  if (TAG_NAMES.has(trimmed.toLowerCase())) return true;
  if (PROTOCOL_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) return true;
  if (/^[\w.-]+\/[\w.-]+(#.*)?$/.test(trimmed)) return true; // GitHub shorthand

  const alternatives = trimmed.split('||').map((part) => part.trim());
  if (alternatives.some((part) => part === '')) return false;

  return alternatives.every((alternative) => {
    // Hyphen ranges: "1.2.3 - 2.3.4"
    const hyphen = /^(.+)\s+-\s+(.+)$/.exec(alternative);
    if (hyphen) {
      return isPartialVersion(hyphen[1]!.trim()) && isPartialVersion(hyphen[2]!.trim());
    }
    const comparators = alternative.split(/\s+/).filter(Boolean);
    if (comparators.length === 0) return false;
    return comparators.every((comparator) => {
      const match = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(comparator);
      if (!match) return false;
      return isPartialVersion(match[2]!.trim());
    });
  });
}

function isPartialVersion(value: string): boolean {
  if (value === '' || value === '*' || value.toLowerCase() === 'x') return true;
  return /^v?\d+(\.(\d+|[xX*]))?(\.(\d+|[xX*]))?(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(value);
}

/** Does `version` satisfy `range`? Supports the common comparator subset. */
export function satisfiesRange(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  const normalised = version.replace(/^v/, '');
  const alternatives = range.split('||').map((part) => part.trim());
  return alternatives.some((alternative) => {
    if (alternative === '*' || alternative === '') return true;
    if (TAG_NAMES.has(alternative.toLowerCase())) return true;
    const comparators = alternative.split(/\s+/).filter(Boolean);
    return comparators.every((comparator) => satisfiesComparator(normalised, comparator));
  });
}

function satisfiesComparator(version: string, comparator: string): boolean {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?/.exec(
    comparator,
  );
  if (!match) return true;
  const operator = match[1] ?? '=';
  const major = Number(match[2]);
  const minor = match[3] === undefined || /[xX*]/.test(match[3]) ? null : Number(match[3]);
  const patch = match[4] === undefined || /[xX*]/.test(match[4]) ? null : Number(match[4]);

  if (operator === '^') {
    const floor = `${major}.${minor ?? 0}.${patch ?? 0}`;
    const ceilingMajor = major > 0 || minor === null ? major + 1 : 0;
    const ceilingMinor = major > 0 || minor === null ? 0 : (minor ?? 0) + 1;
    const ceiling = `${ceilingMajor}.${ceilingMinor}.0`;
    return (
      (compareVersions(version, floor) ?? -1) >= 0 && (compareVersions(version, ceiling) ?? 1) < 0
    );
  }
  if (operator === '~') {
    const floor = `${major}.${minor ?? 0}.${patch ?? 0}`;
    const ceiling = `${major}.${(minor ?? 0) + 1}.0`;
    return (
      (compareVersions(version, floor) ?? -1) >= 0 && (compareVersions(version, ceiling) ?? 1) < 0
    );
  }

  const target = `${major}.${minor ?? 0}.${patch ?? 0}`;
  const comparison = compareVersions(version, target);
  if (comparison === null) return false;
  switch (operator) {
    case '>=':
      return comparison >= 0;
    case '<=':
      return comparison <= 0;
    case '>':
      return comparison > 0;
    case '<':
      return comparison < 0;
    case '=':
      if (minor === null)
        return (
          compareVersions(version, `${major}.0.0`) !== null &&
          parseVersion(version)!.major === major
        );
      if (patch === null) {
        const parsedVersion = parseVersion(version)!;
        return parsedVersion.major === major && parsedVersion.minor === minor;
      }
      return comparison === 0;
    default:
      return true;
  }
}

/** Extract the lowest version a range can resolve to (best effort). */
export function minimumVersionOf(range: string): string | null {
  const match = /(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?/.exec(range);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = match[2] && !/[xX*]/.test(match[2]) ? Number(match[2]) : 0;
  const patch = match[3] && !/[xX*]/.test(match[3]) ? Number(match[3]) : 0;
  return `${major}.${minor}.${patch}`;
}
