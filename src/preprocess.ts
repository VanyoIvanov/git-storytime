import { CommitRecord, InferredArea } from './types';

const JIRA_TICKET_REGEX = /\b[A-Z]{2,10}-\d{1,6}\b/g;
const ISSUE_TICKET_REGEX = /(^|[^A-Za-z0-9])(#[0-9]{1,6})\b/g;

const FRONTEND_HINTS = ['frontend', 'web', 'client', 'ui', 'pages', 'components', 'styles', '.tsx', '.jsx', '.css', '.scss'];
const BACKEND_HINTS = ['backend', 'server', 'api', 'service', 'controller', 'database', 'db', 'migration', '.go', '.py', '.rb', '.java'];
const INFRA_HINTS = ['infra', 'terraform', 'docker', 'k8s', 'helm', '.github', 'ci', 'cd', 'deploy', 'ansible'];

const NOISE_FILE_REGEXES = [
  /package-lock\.json$/i,
  /yarn\.lock$/i,
  /pnpm-lock\.ya?ml$/i,
  /\.snap$/i,
  /(?:^|\/)dist\//i,
  /(?:^|\/)build\//i,
  /(?:^|\/)coverage\//i,
  /\.min\.[jt]s$/i
];
const NOISE_MESSAGE_REGEXES = [/^wip\b/i, /^temp\b/i, /\bformat(?:ting)?\b/i, /\blint\b/i, /\bprettier\b/i];

const BUILTIN_REDACTION_PATTERNS = [
  '\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9._-]{10,}\\.[A-Za-z0-9._-]{10,}\\b',
  '-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----',
  '\\bAKIA[0-9A-Z]{16}\\b',
  '\\b[A-Za-z0-9+/]{80,}={0,2}\\b'
];

export function extractTicketIds(text: string): string[] {
  const jiraMatches = text.match(JIRA_TICKET_REGEX) ?? [];
  const issueMatches = [...text.matchAll(ISSUE_TICKET_REGEX)].map((match) => match[2] ?? '').filter(Boolean);
  return [...new Set([...jiraMatches, ...issueMatches].map((m) => m.toUpperCase()))];
}

function scoreHints(files: string[], hints: string[]): number {
  return files.reduce((score, file) => {
    const lower = file.toLowerCase();
    return score + (hints.some((hint) => lower.includes(hint)) ? 1 : 0);
  }, 0);
}

export function inferArea(files: string[]): InferredArea {
  if (files.length === 0) {
    return 'general';
  }

  const frontendScore = scoreHints(files, FRONTEND_HINTS);
  const backendScore = scoreHints(files, BACKEND_HINTS);
  const infraScore = scoreHints(files, INFRA_HINTS);

  if (frontendScore >= backendScore && frontendScore >= infraScore && frontendScore > 0) {
    return 'frontend';
  }

  if (backendScore >= frontendScore && backendScore >= infraScore && backendScore > 0) {
    return 'backend';
  }

  if (infraScore > 0) {
    return 'infra';
  }

  return 'general';
}

function isNoiseFile(file: string): boolean {
  return NOISE_FILE_REGEXES.some((rx) => rx.test(file));
}

function isNoiseMessage(message: string): boolean {
  return NOISE_MESSAGE_REGEXES.some((rx) => rx.test(message.trim()));
}

export function filterNoise(commits: CommitRecord[]): CommitRecord[] {
  return commits.filter((commit) => {
    if (commit.isMerge) {
      return false;
    }

    const noisyMessage = isNoiseMessage(commit.message);
    const hasOnlyNoiseFiles = commit.files.length > 0 && commit.files.every(isNoiseFile);

    if (noisyMessage && hasOnlyNoiseFiles) {
      return false;
    }

    if (/^wip\b/i.test(commit.message)) {
      return false;
    }

    return true;
  });
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function globToRegExp(glob: string): RegExp {
  const normalized = normalizePath(glob);
  const escaped = normalized.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const withSentinel = escaped.replace(/\*\*/g, '__DOUBLE_STAR__');
  const oneStar = withSentinel.replace(/\*/g, '[^/]*');
  const twoStar = oneStar.replace(/__DOUBLE_STAR__/g, '.*');
  const withQuestion = twoStar.replace(/\?/g, '.');
  return new RegExp(`^${withQuestion}$`, 'i');
}

function matchesAnyGlob(path: string, globs: string[]): boolean {
  const normalizedPath = normalizePath(path);
  return globs.some((glob) => {
    try {
      return globToRegExp(glob).test(normalizedPath);
    } catch {
      return false;
    }
  });
}

export function shouldIncludePath(path: string, allowedGlobs: string[], blockedGlobs: string[]): boolean {
  const inAllowed = allowedGlobs.length > 0 && matchesAnyGlob(path, allowedGlobs);
  if (allowedGlobs.length > 0 && !inAllowed) {
    return false;
  }

  const inBlocked = matchesAnyGlob(path, blockedGlobs);
  if (inBlocked && !inAllowed) {
    return false;
  }

  return true;
}

export function redactText(input: string, patternStrings: string[]): string {
  const mergedPatterns = [...BUILTIN_REDACTION_PATTERNS, ...patternStrings];
  return mergedPatterns.reduce((acc, pattern) => {
    try {
      const regex = parsePattern(pattern);
      return acc.replace(regex, '[REDACTED]');
    } catch {
      return acc;
    }
  }, input);
}

function parsePattern(rawPattern: string): RegExp {
  const slashPattern = rawPattern.match(/^\/([\s\S]*)\/([a-z]*)$/i);
  if (slashPattern) {
    const source = slashPattern[1];
    const flags = slashPattern[2];
    const mergedFlags = [...new Set(`${flags.includes('g') ? flags : `${flags}g`}`)].join('');
    return new RegExp(source, mergedFlags);
  }

  return new RegExp(rawPattern, 'gi');
}

export function deriveTopic(message: string): string {
  const normalized = message
    .toLowerCase()
    .replace(/^(feat|fix|chore|refactor|docs|test)(\(.+?\))?!?:\s*/i, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return 'misc-updates';
  }

  return normalized
    .split(' ')
    .slice(0, 4)
    .join('-');
}
