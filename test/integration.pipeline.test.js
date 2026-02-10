const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { collectCommits } = require('../out/git.js');

function runGit(cwd, args, env = {}) {
  return execFileSync('git', args, {
    cwd,
    env: {
      ...process.env,
      ...env
    },
    stdio: 'pipe'
  }).toString();
}

test('collectCommits parses files, stats, and privacy path filtering', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'git-storytime-it-'));

  try {
    runGit(repo, ['init']);
    runGit(repo, ['config', 'user.email', 'dev@example.com']);
    runGit(repo, ['config', 'user.name', 'Dev']);

    fs.writeFileSync(path.join(repo, 'README.md'), '# demo\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'feat: initial scaffold PROJ-1'], {
      GIT_AUTHOR_DATE: '2026-01-01T09:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-01T09:00:00Z'
    });

    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'src', 'app.ts'), 'export const x = 1;\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'fix: add app logic PROJ-1'], {
      GIT_AUTHOR_DATE: '2026-01-02T09:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-02T09:00:00Z'
    });

    fs.writeFileSync(path.join(repo, '.env.local'), 'API_KEY=secret_value\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'chore: add env file'], {
      GIT_AUTHOR_DATE: '2026-01-03T09:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-03T09:00:00Z'
    });

    const commits = await collectCommits(
      repo,
      {
        fromIso: '2025-12-31T00:00:00.000Z',
        untilIso: '2026-02-01T00:00:00.000Z',
        label: 'integration test range'
      },
      {
        aiProvider: 'none',
        openaiApiKey: '',
        openaiModel: 'gpt-4.1-mini',
        qaPass: true,
        includeDiffs: false,
        maxDiffChars: 1000,
        redactPatterns: [],
        allowedPaths: [],
        blockedPaths: ['.env*', '**/.env*'],
        githubIntegrationEnabled: false,
        githubToken: '',
        issueIntegrationEnabled: false,
        maxCommits: 100,
        cacheTtlHours: 24
      }
    );

    assert.equal(commits.length, 3);
    assert.equal(commits.some((commit) => commit.files.includes('.env.local')), false);
    assert.equal(commits.some((commit) => commit.files.includes('src/app.ts')), true);
    assert.equal(commits.some((commit) => commit.additions > 0), true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
