const test = require('node:test');
const assert = require('node:assert/strict');

const { groupCommits } = require('../out/group.js');

function commit(overrides) {
  return {
    hash: overrides.hash,
    shortHash: overrides.hash.slice(0, 7),
    author: overrides.author || 'Dev',
    dateIso: overrides.dateIso,
    message: overrides.message,
    body: '',
    fileChanges: [],
    files: overrides.files || ['src/app.ts'],
    additions: overrides.additions ?? 5,
    deletions: overrides.deletions ?? 1,
    ticketIds: overrides.ticketIds || [],
    inferredArea: overrides.inferredArea || 'frontend',
    isMerge: false
  };
}

test('groupCommits groups by ticket first', () => {
  const commits = [
    commit({ hash: 'aaaaaaa1', dateIso: '2026-01-01T10:00:00.000Z', message: 'feat: first', ticketIds: ['ABC-1'] }),
    commit({ hash: 'aaaaaaa2', dateIso: '2026-01-01T11:00:00.000Z', message: 'fix: second', ticketIds: ['ABC-1'] })
  ];

  const chunks = groupCommits(commits);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].ticketIds.includes('ABC-1'), true);
});

test('groupCommits applies area/time proximity fallback for no-ticket commits', () => {
  const commits = [
    commit({ hash: 'bbbbbbb1', dateIso: '2026-01-01T10:00:00.000Z', message: 'feat: login flow', inferredArea: 'frontend' }),
    commit({ hash: 'bbbbbbb2', dateIso: '2026-01-01T18:00:00.000Z', message: 'fix: login button state', inferredArea: 'frontend' }),
    commit({ hash: 'bbbbbbb3', dateIso: '2026-01-05T18:00:00.000Z', message: 'feat: deploy chart', inferredArea: 'infra' })
  ];

  const chunks = groupCommits(commits);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].importanceScore > 0, true);
  assert.equal(chunks[1].importanceScore > 0, true);
});
