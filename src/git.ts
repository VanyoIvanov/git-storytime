import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CommitRecord, FileChange, FileChangeStatus, ReportRange, StorytimeSettings } from './types';
import { extractTicketIds, inferArea, redactText, shouldIncludePath } from './preprocess';

const execFileAsync = promisify(execFile);

interface CommitMeta {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  message: string;
  body: string;
  isMerge: boolean;
}

interface NumStatLine {
  additions: number;
  deletions: number;
  path: string;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: 20 * 1024 * 1024
  });
  return stdout.toString();
}

function parseCommitMeta(logOutput: string): CommitMeta[] {
  return logOutput
    .split('\x1e')
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const [hash, shortHash, author, dateIso, message, body, parentList] = block.split('\x1f');
      const parentCount = parentList ? parentList.trim().split(/\s+/).filter(Boolean).length : 1;
      return {
        hash: hash ?? '',
        shortHash: shortHash ?? '',
        author: author ?? '',
        dateIso: dateIso ?? '',
        message: message ?? '',
        body: body ?? '',
        isMerge: parentCount > 1 || /^Merge\s/i.test(message ?? '')
      };
    })
    .filter((meta) => Boolean(meta.hash));
}

function toChangeStatus(raw: string): FileChangeStatus {
  const code = raw.trim().charAt(0).toUpperCase();
  if (code === 'A' || code === 'M' || code === 'D' || code === 'R') {
    return code;
  }
  return 'T';
}

function parseNameStatus(output: string): Array<Omit<FileChange, 'additions' | 'deletions'>> {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('\t').map((part) => part.trim()).filter(Boolean);
      const rawStatus = parts[0] ?? 'M';
      const status = toChangeStatus(rawStatus);

      if (status === 'R' && parts.length >= 3) {
        return {
          status,
          previousPath: parts[1],
          path: parts[2]
        };
      }

      return {
        status,
        path: parts[1] ?? ''
      };
    })
    .filter((change) => Boolean(change.path));
}

function parseNumStat(output: string): NumStatLine[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [additionsRaw, deletionsRaw, path] = line.split('\t');
      const additions = additionsRaw === '-' ? 0 : Number.parseInt(additionsRaw ?? '0', 10);
      const deletions = deletionsRaw === '-' ? 0 : Number.parseInt(deletionsRaw ?? '0', 10);

      return {
        additions: Number.isFinite(additions) ? additions : 0,
        deletions: Number.isFinite(deletions) ? deletions : 0,
        path: (path ?? '').trim()
      };
    })
    .filter((entry) => Boolean(entry.path));
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function consume(): Promise<void> {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]);
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => consume());
  await Promise.all(workers);
  return results;
}

async function getCommitChangeSet(
  cwd: string,
  hash: string
): Promise<{ fileChanges: FileChange[]; files: string[]; additions: number; deletions: number }> {
  const [nameStatusRaw, numStatRaw] = await Promise.all([
    git(cwd, ['show', '--name-status', '--format=', hash]),
    git(cwd, ['show', '--numstat', '--format=', hash])
  ]);

  const statusRows = parseNameStatus(nameStatusRaw);
  const numStatRows = parseNumStat(numStatRaw);
  const size = Math.max(statusRows.length, numStatRows.length);

  const fileChanges: FileChange[] = [];

  for (let index = 0; index < size; index += 1) {
    const status = statusRows[index];
    const stat = numStatRows[index];
    const path = status?.path || stat?.path;

    if (!path) {
      continue;
    }

    fileChanges.push({
      path,
      previousPath: status?.previousPath,
      status: status?.status ?? 'M',
      additions: stat?.additions ?? 0,
      deletions: stat?.deletions ?? 0
    });
  }

  const files = fileChanges.map((change) => change.path);
  const additions = fileChanges.reduce((sum, change) => sum + change.additions, 0);
  const deletions = fileChanges.reduce((sum, change) => sum + change.deletions, 0);

  return {
    fileChanges,
    files,
    additions,
    deletions
  };
}

async function getDiffSnippet(cwd: string, hash: string, maxChars: number): Promise<string | undefined> {
  if (maxChars <= 0) {
    return undefined;
  }
  const output = await git(cwd, ['show', '--format=', '--unified=0', hash]);
  const trimmed = output.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxChars);
}

export async function collectCommits(
  repoPath: string,
  range: ReportRange,
  settings: StorytimeSettings
): Promise<CommitRecord[]> {
  const logFormat = '%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1f%b%x1f%P%x1e';
  const logOutput = await git(repoPath, [
    'log',
    `--since=${range.fromIso}`,
    `--until=${range.untilIso}`,
    `--pretty=format:${logFormat}`,
    '--reverse',
    `--max-count=${settings.maxCommits}`
  ]);

  const raw = parseCommitMeta(logOutput);

  const commits = await mapWithConcurrency(raw, 8, async (meta) => {
    const changeSet = await getCommitChangeSet(repoPath, meta.hash).catch(() => ({
      fileChanges: [],
      files: [],
      additions: 0,
      deletions: 0
    }));
    const filteredChanges = changeSet.fileChanges.filter((change) =>
      shouldIncludePath(change.path, settings.allowedPaths, settings.blockedPaths)
    );
    const files = filteredChanges.map((change) => change.path);
    const additions = filteredChanges.reduce((sum, change) => sum + change.additions, 0);
    const deletions = filteredChanges.reduce((sum, change) => sum + change.deletions, 0);
    const ticketIds = extractTicketIds(`${meta.message}\n${meta.body}`);
    const area = inferArea(files);
    const message = redactText(meta.message, settings.redactPatterns);
    const body = redactText(meta.body, settings.redactPatterns);
    const diffSnippet = settings.includeDiffs
      ? redactText(
          (await getDiffSnippet(repoPath, meta.hash, settings.maxDiffChars).catch(() => undefined)) ?? '',
          settings.redactPatterns
        )
      : undefined;

    return {
      hash: meta.hash,
      shortHash: meta.shortHash,
      author: meta.author,
      dateIso: meta.dateIso,
      message,
      body,
      fileChanges: filteredChanges,
      files,
      additions,
      deletions,
      ticketIds,
      inferredArea: area,
      isMerge: meta.isMerge,
      diffSnippet: diffSnippet || undefined
    } satisfies CommitRecord;
  });

  return commits;
}
