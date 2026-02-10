const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractTicketIds,
  redactText,
  shouldIncludePath,
  filterNoise
} = require('../out/preprocess.js');

test('extractTicketIds finds jira and issue-style ids', () => {
  const ids = extractTicketIds('Fixes ABC-123 and refs #42, abc-123 duplicate');
  assert.deepEqual(ids, ['ABC-123', '#42']);
});

test('redactText applies builtin and custom redaction patterns', () => {
  const source = 'token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcde12345.zyx987654 and SECRET=abc123456789';
  const redacted = redactText(source, ['SECRET\\s*=\\s*[A-Za-z0-9]+']);
  assert.equal(redacted.includes('[REDACTED]'), true);
  assert.equal(redacted.includes('SECRET='), false);
});

test('shouldIncludePath enforces block list and optional allow list', () => {
  assert.equal(shouldIncludePath('src/app.ts', [], ['**/.env*']), true);
  assert.equal(shouldIncludePath('.env.local', [], ['**/.env*', '.env*']), false);
  assert.equal(shouldIncludePath('safe/.env.sample', ['safe/**'], ['**/.env*']), true);
  assert.equal(shouldIncludePath('infra/secret.key', ['src/**'], ['**/*.key']), false);
});

test('filterNoise drops merge and wip commits', () => {
  const filtered = filterNoise([
    {
      hash: '1',
      shortHash: '1',
      author: 'A',
      dateIso: new Date().toISOString(),
      message: 'Merge branch main',
      body: '',
      fileChanges: [],
      files: ['src/a.ts'],
      additions: 1,
      deletions: 0,
      ticketIds: [],
      inferredArea: 'backend',
      isMerge: true
    },
    {
      hash: '2',
      shortHash: '2',
      author: 'A',
      dateIso: new Date().toISOString(),
      message: 'wip: try thing',
      body: '',
      fileChanges: [],
      files: ['src/b.ts'],
      additions: 1,
      deletions: 0,
      ticketIds: [],
      inferredArea: 'backend',
      isMerge: false
    },
    {
      hash: '3',
      shortHash: '3',
      author: 'A',
      dateIso: new Date().toISOString(),
      message: 'feat: add endpoint',
      body: '',
      fileChanges: [],
      files: ['src/c.ts'],
      additions: 10,
      deletions: 0,
      ticketIds: [],
      inferredArea: 'backend',
      isMerge: false
    }
  ]);

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].hash, '3');
});
