import { spawnSync } from 'node:child_process';

export interface Commit {
  sha: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  message: string;
}

export interface DcoViolation {
  sha: string;
  subject: string;
  problem: string;
}

const FIELD = '\x00';
const RECORD = '\x1e';
const LOG_FORMAT = '%H%x00%P%x00%an%x00%ae%x00%B%x1e';
const SIGN_OFF = /^Signed-off-by:[ \t]*(.*?)[ \t]*<([^<>\s]+)>[ \t]*$/;

// GitHub sends an all-zero "before" sha for the first push of a branch.
const NO_COMMIT = /^0+$/;

export function parseGitLog(output: string): Commit[] {
  return output
    .split(RECORD)
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record !== '')
    .map((record) => {
      const [sha, parents, authorName, authorEmail, message, ...rest] = record.split(FIELD);
      if (
        sha === undefined ||
        parents === undefined ||
        authorName === undefined ||
        authorEmail === undefined ||
        message === undefined ||
        rest.length > 0
      ) {
        throw new Error(`Unexpected git log record: ${JSON.stringify(record.slice(0, 80))}`);
      }
      return {
        sha,
        parents: parents === '' ? [] : parents.split(' '),
        authorName,
        authorEmail,
        message,
      };
    });
}

export function signOffs(message: string): { name: string; email: string }[] {
  const result: { name: string; email: string }[] = [];
  for (const line of message.split('\n')) {
    const match = SIGN_OFF.exec(line.trimEnd());
    if (match?.[1] !== undefined && match[2] !== undefined) {
      result.push({ name: match[1], email: match[2] });
    }
  }
  return result;
}

// The sign-off certifies the author's own contribution, so it must name the author.
// Merge commits add no code of their own and are skipped.
export function findDcoViolations(commits: readonly Commit[]): DcoViolation[] {
  const violations: DcoViolation[] = [];
  for (const commit of commits) {
    if (commit.parents.length > 1) continue;
    const subject = commit.message.split('\n', 1)[0] ?? '';
    const lines = signOffs(commit.message);
    if (lines.length === 0) {
      violations.push({ sha: commit.sha, subject, problem: 'no Signed-off-by line' });
      continue;
    }
    const byAuthor = lines.some(
      (line) =>
        line.name === commit.authorName &&
        line.email.toLowerCase() === commit.authorEmail.toLowerCase(),
    );
    if (!byAuthor) {
      violations.push({
        sha: commit.sha,
        subject,
        problem: `no Signed-off-by for the author ${commit.authorName} <${commit.authorEmail}>`,
      });
    }
  }
  return violations;
}

export interface CommitRange {
  cwd?: string | undefined;
  base?: string | undefined;
  head?: string | undefined;
}

export function readCommits(options: CommitRange): Commit[] {
  const head = options.head ?? 'HEAD';
  const base = options.base ?? '';
  const range = base === '' || NO_COMMIT.test(base) ? head : `${base}..${head}`;
  const result = spawnSync('git', ['log', `--format=${LOG_FORMAT}`, '--end-of-options', range], {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`git log ${range} failed: ${result.stderr.trim()}`);
  }
  return parseGitLog(result.stdout);
}

// Usage: node scripts/check-dco.ts [base] [head]
// Checks the commits in base..head; without a base, every commit reachable from head.
if (import.meta.main) {
  const [base, head] = process.argv.slice(2);
  const commits = readCommits({ base, head });
  const violations = findDcoViolations(commits);
  if (violations.length > 0) {
    console.error(
      `DCO: ${String(violations.length)} of ${String(commits.length)} commits lack a valid sign-off:`,
    );
    for (const v of violations) {
      console.error(`  ${v.sha.slice(0, 12)} ${v.subject}: ${v.problem}`);
    }
    console.error(
      'Sign off with `git commit --signoff`; for earlier commits, `git rebase --signoff <base>`.',
    );
    console.error('See CONTRIBUTING.md.');
    process.exit(1);
  }
  console.log(`DCO OK: ${String(commits.length)} commits checked.`);
}
