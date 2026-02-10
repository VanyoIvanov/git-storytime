import * as vscode from 'vscode';
import { composeNarrative, qaAdjustMarkdown, summarizeChunk } from './ai';
import { SummaryCache } from './cache';
import { collectCommits } from './git';
import { groupCommits } from './group';
import { filterNoise } from './preprocess';
import { ChunkSummary, CommitChunk, CommitRecord, ReportRange, StoryMetrics, StoryReport, StorytimeSettings } from './types';

function compactFiles(files: string[]): string {
  if (files.length === 0) {
    return '(no file metadata)';
  }

  const shown = files.slice(0, 6).join(', ');
  const remainder = files.length - 6;
  return remainder > 0 ? `${shown}, +${remainder} more` : shown;
}

function renderBullets(items: string[]): string {
  return items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (none)';
}

function topDirectory(path: string): string {
  const normalized = path.replace(/^\//, '');
  if (!normalized.includes('/')) {
    return normalized || '(root)';
  }
  return normalized.split('/')[0] || '(root)';
}

function topCounts(map: Map<string, number>, limit: number): Array<{ key: string; count: number }> {
  return [...map.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return a[0].localeCompare(b[0]);
    })
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

function computeMetrics(rawCommits: CommitRecord[], commits: CommitRecord[], chunks: CommitChunk[]): StoryMetrics {
  const uniqueFiles = new Set<string>();
  const dirCounts = new Map<string, number>();
  const authorCounts = new Map<string, number>();

  let additions = 0;
  let deletions = 0;

  for (const commit of commits) {
    additions += commit.additions;
    deletions += commit.deletions;

    authorCounts.set(commit.author, (authorCounts.get(commit.author) ?? 0) + 1);

    for (const file of commit.files) {
      uniqueFiles.add(file);
      const dir = topDirectory(file);
      dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + 1);
    }
  }

  return {
    commitCount: rawCommits.length,
    filteredCommitCount: commits.length,
    chunkCount: chunks.length,
    filesTouched: uniqueFiles.size,
    additions,
    deletions,
    topDirs: topCounts(dirCounts, 5).map((entry) => ({ dir: entry.key, count: entry.count })),
    topAuthors: topCounts(authorCounts, 5).map((entry) => ({ author: entry.key, count: entry.count }))
  };
}

function renderTopPairs(items: Array<{ label: string; count: number }>): string {
  return items.length > 0 ? items.map((item) => `- ${item.label}: ${item.count}`).join('\n') : '- (none)';
}

function buildMarkdown(report: Omit<StoryReport, 'markdown'>): string {
  const header = [
    '# Git Storytime Report',
    '',
    `- Repo: \`${report.repoPath}\``,
    `- Range: ${report.range.label} (${report.range.fromIso} -> ${report.range.untilIso})`,
    `- Generated: ${report.generatedAtIso}`,
    ''
  ].join('\n');

  const metrics = [
    '## Metrics',
    `- Commits scanned: ${report.metrics.commitCount}`,
    `- Commits after filtering: ${report.metrics.filteredCommitCount}`,
    `- Chunks: ${report.metrics.chunkCount}`,
    `- Unique files touched: ${report.metrics.filesTouched}`,
    `- Churn (additions/deletions): +${report.metrics.additions} / -${report.metrics.deletions}`,
    '',
    '### Top Directories',
    renderTopPairs(report.metrics.topDirs.map((dir) => ({ label: dir.dir, count: dir.count }))),
    '',
    '### Top Authors',
    renderTopPairs(report.metrics.topAuthors.map((author) => ({ label: author.author, count: author.count }))),
    ''
  ].join('\n');

  const sections = [
    '## Highlights',
    renderBullets(report.sections.highlights),
    '',
    '## Shipped Features',
    renderBullets(report.sections.shippedFeatures),
    '',
    '## Fixes',
    renderBullets(report.sections.fixes),
    '',
    '## Tech Debt',
    renderBullets(report.sections.techDebt),
    '',
    '## Risks',
    renderBullets(report.sections.risks),
    '',
    '## Next Steps',
    renderBullets(report.sections.nextSteps),
    ''
  ].join('\n');

  const chunkDetails = report.chunkSummaries
    .map((chunk, index) => {
      const tickets = chunk.evidence.flatMap((e) => e.ticketIds);
      const uniqueTickets = [...new Set(tickets)];

      return [
        `### ${index + 1}. ${chunk.title}`,
        `- Area: ${chunk.area}`,
        `- Importance score: ${chunk.importanceScore.toFixed(2)}`,
        `- Tickets: ${uniqueTickets.join(', ') || 'none'}`,
        `- Summary: ${chunk.summary}`,
        '- Evidence:',
        ...chunk.evidence.map(
          (e) => `  - \`${e.hash}\` ${e.message} (files: ${compactFiles(e.files)}, +${e.additions}/-${e.deletions})`
        ),
        ''
      ].join('\n');
    })
    .join('\n');

  return [header, metrics, sections, '## Appendix: Evidence', chunkDetails].join('\n');
}

async function summarizeChunks(
  chunks: CommitChunk[],
  settings: StorytimeSettings,
  cache: SummaryCache
): Promise<ChunkSummary[]> {
  const summaries: ChunkSummary[] = [];

  for (const chunk of chunks) {
    const cacheKey = cache.key([
      chunk.id,
      settings.aiProvider,
      settings.openaiModel,
      settings.includeDiffs ? 'withDiffs' : 'noDiffs'
    ]);

    const cached = cache.get<ChunkSummary>(cacheKey);
    if (cached) {
      summaries.push(cached);
      continue;
    }

    const ai = await summarizeChunk(chunk, settings);
    const summary: ChunkSummary = {
      chunkId: chunk.id,
      title: chunk.title,
      area: chunk.area,
      importanceScore: chunk.importanceScore,
      summary: ai.summary,
      highlights: ai.highlights,
      evidence: chunk.commits.map((commit) => ({
        hash: commit.shortHash,
        message: commit.message,
        files: commit.files,
        ticketIds: commit.ticketIds,
        additions: commit.additions,
        deletions: commit.deletions
      }))
    };

    summaries.push(summary);
    await cache.set(cacheKey, summary);
  }

  return summaries;
}

export async function generateStoryReport(
  repoPath: string,
  range: ReportRange,
  settings: StorytimeSettings,
  context: vscode.ExtensionContext
): Promise<StoryReport> {
  const commits = await collectCommits(repoPath, range, settings);
  const filtered = filterNoise(commits);
  const chunks = groupCommits(filtered);

  const cache = new SummaryCache(context.workspaceState, settings.cacheTtlHours);
  const chunkSummaries = await summarizeChunks(chunks, settings, cache);

  const sections = await composeNarrative(chunkSummaries, range, settings);
  const metrics = computeMetrics(commits, filtered, chunks);
  const baseReport = {
    repoPath,
    range,
    generatedAtIso: new Date().toISOString(),
    metrics,
    sections,
    chunkSummaries
  };

  const initialMarkdown = buildMarkdown(baseReport);
  const markdown = await qaAdjustMarkdown(initialMarkdown, chunkSummaries, settings);

  return {
    ...baseReport,
    markdown
  };
}
