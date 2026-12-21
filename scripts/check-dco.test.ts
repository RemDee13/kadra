import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Commit } from './check-dco.ts';
import { findDcoViolations, parseGitLog, readCommits, signOffs } from './check-dco.ts';

const AUTHOR = { name: 'Ada Lovelace', email: 'ada@example.com' };
const SCRIPT = fileURLToPath(new URL('./check-dco.ts', import.meta.url));

function commit(overrides: Partial<Commit>): Commit {
  return {
    sha: 'a'.repeat(40),
    parents: ['b'.repeat(40)],
    authorName: AUTHOR.name,
    authorEmail: AUTHOR.email,
    message: `feat: add a thing\n\nSigned-off-by: ${AUTHOR.name} <${AUTHOR.email}>\n`,
    ...overrides,
  };
}

describe('signOffs', () => {
  it('reads every Signed-off-by line', () => {
    const message = [
      'fix: a bug',
      '',
      'Signed-off-by: Ada Lovelace <ada@example.com>',
      'Signed-off-by:   Charles Babbage   <charles@example.com>  ',
      'Reviewed-by: Someone <someone@example.com>',
    ].join('\n');
    expect(signOffs(message)).toEqual([
      { name: 'Ada Lovelace', email: 'ada@example.com' },
      { name: 'Charles Babbage', email: 'charles@example.com' },
    ]);
  });

  it('ignores malformed lines', () => {
    const message = [
      'Signed-off-by: Ada Lovelace',
      'Signed-off-by: <>',
      'signed-off-by: Ada Lovelace <ada@example.com>',
      ' Signed-off-by: Ada Lovelace <ada@example.com>',
    ].join('\n');
    expect(signOffs(message)).toEqual([]);
  });
});

describe('findDcoViolations', () => {
  it('passes a commit signed off by its author', () => {
    expect(findDcoViolations([commit({})])).toEqual([]);
  });

  it('compares the email without case', () => {
    const message = 'feat: x\n\nSigned-off-by: Ada Lovelace <Ada@Example.com>\n';
    expect(findDcoViolations([commit({ message })])).toEqual([]);
  });

  it('reports a commit without a sign-off', () => {
    const violations = findDcoViolations([commit({ message: 'feat: unsigned\n' })]);
    expect(violations).toEqual([
      { sha: 'a'.repeat(40), subject: 'feat: unsigned', problem: 'no Signed-off-by line' },
    ]);
  });

  it('reports a sign-off by someone other than the author', () => {
    const message = 'feat: x\n\nSigned-off-by: Charles Babbage <charles@example.com>\n';
    const violations = findDcoViolations([commit({ message })]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.problem).toBe(
      'no Signed-off-by for the author Ada Lovelace <ada@example.com>',
    );
  });

  it('skips merge commits', () => {
    const merge = commit({ parents: ['b'.repeat(40), 'c'.repeat(40)], message: 'Merge\n' });
    expect(findDcoViolations([merge])).toEqual([]);
  });
});

describe('parseGitLog', () => {
  it('splits records and fields', () => {
    const output =
      `${'a'.repeat(40)}\x00${'b'.repeat(40)}\x00Ada Lovelace\x00ada@example.com\x00feat: one\n\x1e\n` +
      `${'b'.repeat(40)}\x00\x00Ada Lovelace\x00ada@example.com\x00chore: root\n\x1e\n`;
    expect(parseGitLog(output)).toEqual([
      {
        sha: 'a'.repeat(40),
        parents: ['b'.repeat(40)],
        authorName: 'Ada Lovelace',
        authorEmail: 'ada@example.com',
        message: 'feat: one\n',
      },
      {
        sha: 'b'.repeat(40),
        parents: [],
        authorName: 'Ada Lovelace',
        authorEmail: 'ada@example.com',
        message: 'chore: root\n',
      },
    ]);
  });

  it('rejects a record with missing fields', () => {
    expect(() => parseGitLog('abc\x00def\x1e')).toThrow(/Unexpected git log record/);
  });
});

describe('a real repository', () => {
  let dir = '';
  let repo = '';

  // Isolated from the developer's git config: no hooks, signing or identity leak in.
  const git = (...args: string[]): string => {
    const result = spawnSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'),
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_MERGE_AUTOEDIT: 'no',
        GIT_AUTHOR_NAME: AUTHOR.name,
        GIT_AUTHOR_EMAIL: AUTHOR.email,
        GIT_COMMITTER_NAME: AUTHOR.name,
        GIT_COMMITTER_EMAIL: AUTHOR.email,
      },
    });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };

  const runScript = (...args: string[]) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8' });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kadra-dco-'));
    // An empty file, not the null device, which git on Windows cannot read as a config.
    writeFileSync(join(dir, 'gitconfig'), '');
    repo = join(dir, 'repo');
    mkdirSync(repo);
    git('init', '--quiet', '--initial-branch=main');
    git('commit', '--quiet', '--allow-empty', '--signoff', '-m', 'chore: initial commit');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes commits made with --signoff', () => {
    const base = git('rev-parse', 'HEAD');
    git('commit', '--quiet', '--allow-empty', '--signoff', '-m', 'feat: signed');

    expect(findDcoViolations(readCommits({ cwd: repo, base, head: 'HEAD' }))).toEqual([]);
    const result = runScript(base, 'HEAD');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('DCO OK: 1 commits checked.');
  });

  it('catches a commit without a sign-off and exits with an error', () => {
    const base = git('rev-parse', 'HEAD');
    git('commit', '--quiet', '--allow-empty', '--signoff', '-m', 'feat: signed');
    git('commit', '--quiet', '--allow-empty', '-m', 'feat: unsigned');

    const violations = findDcoViolations(readCommits({ cwd: repo, base, head: 'HEAD' }));
    expect(violations.map((v) => v.subject)).toEqual(['feat: unsigned']);

    const result = runScript(base, 'HEAD');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('feat: unsigned: no Signed-off-by line');
  });

  it('checks every commit from head when the base is the all-zero sha', () => {
    git('commit', '--quiet', '--allow-empty', '-m', 'feat: unsigned');
    const commits = readCommits({ cwd: repo, base: '0'.repeat(40), head: 'HEAD' });
    expect(commits).toHaveLength(2);
    expect(findDcoViolations(commits)).toHaveLength(1);
  });

  it('skips a merge commit without a sign-off', () => {
    const base = git('rev-parse', 'HEAD');
    git('switch', '--quiet', '--create', 'topic');
    git('commit', '--quiet', '--allow-empty', '--signoff', '-m', 'feat: on topic');
    git('switch', '--quiet', 'main');
    git('commit', '--quiet', '--allow-empty', '--signoff', '-m', 'feat: on main');
    git('merge', '--quiet', '--no-ff', '-m', 'Merge branch topic', 'topic');

    const commits = readCommits({ cwd: repo, base, head: 'HEAD' });
    expect(commits).toHaveLength(3);
    expect(findDcoViolations(commits)).toEqual([]);
  });
});
