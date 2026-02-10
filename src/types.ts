export type ReportRangePreset = 'lastSprint' | 'lastMonth' | 'custom';

export interface ReportRange {
  fromIso: string;
  untilIso: string;
  label: string;
}

export type FileChangeStatus = 'A' | 'M' | 'D' | 'R' | 'T';

export interface FileChange {
  path: string;
  status: FileChangeStatus;
  previousPath?: string;
  additions: number;
  deletions: number;
}

export interface CommitRecord {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  message: string;
  body: string;
  fileChanges: FileChange[];
  files: string[];
  additions: number;
  deletions: number;
  ticketIds: string[];
  inferredArea: InferredArea;
  isMerge: boolean;
  diffSnippet?: string;
}

export type InferredArea = 'frontend' | 'backend' | 'infra' | 'general';

export interface CommitChunk {
  id: string;
  title: string;
  area: InferredArea;
  ticketIds: string[];
  commits: CommitRecord[];
  importanceScore: number;
}

export interface ChunkSummary {
  chunkId: string;
  title: string;
  area: InferredArea;
  importanceScore: number;
  summary: string;
  highlights: string[];
  evidence: Array<{
    hash: string;
    message: string;
    files: string[];
    ticketIds: string[];
    additions: number;
    deletions: number;
  }>;
}

export interface NarrativeSections {
  highlights: string[];
  shippedFeatures: string[];
  fixes: string[];
  techDebt: string[];
  risks: string[];
  nextSteps: string[];
}

export interface StoryMetrics {
  commitCount: number;
  filteredCommitCount: number;
  chunkCount: number;
  filesTouched: number;
  additions: number;
  deletions: number;
  topDirs: Array<{
    dir: string;
    count: number;
  }>;
  topAuthors: Array<{
    author: string;
    count: number;
  }>;
}

export interface StoryReport {
  repoPath: string;
  range: ReportRange;
  generatedAtIso: string;
  metrics: StoryMetrics;
  sections: NarrativeSections;
  chunkSummaries: ChunkSummary[];
  markdown: string;
}

export interface StorytimeSettings {
  aiProvider: 'none' | 'openai';
  openaiApiKey: string;
  openaiModel: string;
  qaPass: boolean;
  includeDiffs: boolean;
  maxDiffChars: number;
  redactPatterns: string[];
  allowedPaths: string[];
  blockedPaths: string[];
  githubIntegrationEnabled: boolean;
  githubToken: string;
  issueIntegrationEnabled: boolean;
  maxCommits: number;
  cacheTtlHours: number;
}
