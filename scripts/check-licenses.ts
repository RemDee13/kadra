import { spawnSync } from 'node:child_process';
import { z } from 'zod';

// Every dependency, dev tools included, must be under a permissive license that is
// compatible with Apache-2.0 and asks nothing of people who use kadra.
const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'Apache-2.0',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
]);

// Dev-only packages outside the policy, each allowed only under the license it had when
// approved: a relicensed release fails the check again.
export const LICENSE_EXCEPTIONS: Readonly<Record<string, { license: string; reason: string }>> = {
  'caniuse-lite': {
    license: 'CC-BY-4.0',
    reason: 'browser support data; reaches only the lint toolchain via eslint-plugin-react-hooks',
  },
  minimatch: {
    license: 'BlueOak-1.0.0',
    reason: 'glob matching inside eslint; 11.0.8 and later fix ReDoS and escaping advisories',
  },
  '@isaacs/nonrecursive-glob-match': {
    license: 'BlueOak-1.0.0',
    reason: 'a dependency of minimatch, so it reaches only the lint toolchain too',
  },
};

const LicenseReportSchema = z.record(
  z.string(),
  z.array(
    z.object({
      name: z.string(),
      versions: z.array(z.string()),
      license: z.string(),
    }),
  ),
);

export type LicenseReport = z.infer<typeof LicenseReportSchema>;

export interface Violation {
  name: string;
  versions: string[];
  license: string;
}

type Token = '(' | ')' | 'AND' | 'OR' | 'WITH' | { id: string };

function tokenize(expression: string): Token[] {
  const words = expression.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/);
  return words
    .filter((word) => word !== '')
    .map((word): Token => {
      if (word === '(' || word === ')' || word === 'AND' || word === 'OR' || word === 'WITH') {
        return word;
      }
      return { id: word };
    });
}

// SPDX: AND binds tighter than OR. A license exception (WITH) is never allowed automatically.
export function isAllowedLicense(expression: string): boolean {
  const tokens = tokenize(expression);
  let position = 0;

  const parseOr = (): boolean => {
    let allowed = parseAnd();
    while (tokens[position] === 'OR') {
      position += 1;
      const next = parseAnd();
      allowed = allowed || next;
    }
    return allowed;
  };

  const parseAnd = (): boolean => {
    let allowed = parseTerm();
    while (tokens[position] === 'AND') {
      position += 1;
      const next = parseTerm();
      allowed = allowed && next;
    }
    return allowed;
  };

  const parseTerm = (): boolean => {
    const token = tokens[position];
    position += 1;
    if (token === '(') {
      const allowed = parseOr();
      if (tokens[position] !== ')') throw new Error(`Unbalanced license expression: ${expression}`);
      position += 1;
      return allowed;
    }
    if (token === undefined || typeof token === 'string') {
      throw new Error(`Malformed license expression: ${expression}`);
    }
    if (tokens[position] === 'WITH') {
      position += 2;
      return false;
    }
    return ALLOWED_LICENSES.has(token.id);
  };

  try {
    const allowed = parseOr();
    return position === tokens.length && allowed;
  } catch {
    return false;
  }
}

export function findViolations(report: LicenseReport): Violation[] {
  const violations: Violation[] = [];
  for (const packages of Object.values(report)) {
    for (const pkg of packages) {
      const exception = Object.hasOwn(LICENSE_EXCEPTIONS, pkg.name)
        ? LICENSE_EXCEPTIONS[pkg.name]
        : undefined;
      if (exception?.license === pkg.license) continue;
      if (!isAllowedLicense(pkg.license)) {
        violations.push({ name: pkg.name, versions: pkg.versions, license: pkg.license });
      }
    }
  }
  return violations.sort((a, b) => a.name.localeCompare(b.name));
}

// --recursive: without it pnpm lists only the root's dependencies, not those of packages/*.
function readLicenseReport(): LicenseReport {
  const result = spawnSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    throw new Error(`pnpm licenses list failed: ${result.stderr}`);
  }
  return LicenseReportSchema.parse(JSON.parse(result.stdout));
}

if (import.meta.main) {
  const report = readLicenseReport();
  const total = Object.values(report).reduce((sum, packages) => sum + packages.length, 0);
  const violations = findViolations(report);
  if (violations.length > 0) {
    console.error(`License policy violations (${String(violations.length)} of ${String(total)}):`);
    for (const v of violations) {
      console.error(`  ${v.name}@${v.versions.join(', ')}: ${v.license}`);
    }
    process.exit(1);
  }
  console.log(`Licenses OK: ${String(total)} packages.`);
}
