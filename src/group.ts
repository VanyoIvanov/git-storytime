import { createHash } from 'node:crypto';
import { CommitChunk, CommitRecord } from './types';
import { deriveTopic } from './preprocess';

const TIME_WINDOW_MS = 48 * 60 * 60 * 1000;

interface RollingBucket {
  key: string;
  area: CommitRecord['inferredArea'];
  topic: string;
  lastTimestamp: number;
  commits: CommitRecord[];
}

function importanceScore(commits: CommitRecord[]): number {
  const uniqueFiles = new Set(commits.flatMap((commit) => commit.files));
  const totalAdditions = commits.reduce((sum, commit) => sum + commit.additions, 0);
  const totalDeletions = commits.reduce((sum, commit) => sum + commit.deletions, 0);
  const messages = commits.map((commit) => commit.message.toLowerCase()).join(' ');
  const files = [...uniqueFiles].join(' ').toLowerCase();

  let score = commits.length * 3 + uniqueFiles.size * 0.6;
  score += Math.min(8, (totalAdditions + totalDeletions) / 120);

  if (/\b(feat|feature|implement|introduce|support|add)\b/.test(messages)) {
    score += 3;
  }

  if (/\b(fix|bug|hotfix|regression|incident|security)\b/.test(messages)) {
    score += 4;
  }

  if (/\b(auth|payment|infra|deploy|migration|schema)\b/.test(`${messages} ${files}`)) {
    score += 3;
  }

  if (commits[0]?.inferredArea === 'infra') {
    score += 2;
  }

  return Number(score.toFixed(2));
}

function chunkTitle(key: string, commits: CommitRecord[]): string {
  if (key.startsWith('ticket:')) {
    const ticket = key.slice('ticket:'.length);
    const firstMessage = commits[0]?.message ?? 'Ticket updates';
    return `${ticket} - ${firstMessage}`;
  }

  const area = commits[0]?.inferredArea ?? 'general';
  const topic = deriveTopic(commits[0]?.message ?? '').replace(/-/g, ' ');
  return `${area} - ${topic || 'updates'}`;
}

function buildNonTicketBuckets(nonTicketCommits: CommitRecord[]): RollingBucket[] {
  const buckets: RollingBucket[] = [];

  for (const commit of nonTicketCommits) {
    const timestamp = new Date(commit.dateIso).getTime();
    const topic = deriveTopic(commit.message);

    let candidate: RollingBucket | undefined;
    for (const bucket of buckets) {
      const closeInTime = timestamp - bucket.lastTimestamp <= TIME_WINDOW_MS;
      if (!closeInTime || bucket.area !== commit.inferredArea) {
        continue;
      }

      const similarTopic = bucket.topic === topic;
      const nearTime = timestamp - bucket.lastTimestamp <= 24 * 60 * 60 * 1000;
      if (similarTopic || nearTime) {
        candidate = bucket;
      }
    }

    if (!candidate) {
      const key = `area:${commit.inferredArea}:${timestamp}`;
      buckets.push({
        key,
        area: commit.inferredArea,
        topic,
        lastTimestamp: timestamp,
        commits: [commit]
      });
      continue;
    }

    candidate.commits.push(commit);
    candidate.lastTimestamp = timestamp;
  }

  return buckets;
}

export function groupCommits(commits: CommitRecord[]): CommitChunk[] {
  const sorted = [...commits].sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  const ticketGrouped = new Map<string, CommitRecord[]>();
  const nonTicketCommits: CommitRecord[] = [];

  for (const commit of sorted) {
    if (commit.ticketIds.length > 0) {
      const key = `ticket:${commit.ticketIds[0]}`;
      const bucket = ticketGrouped.get(key);
      if (bucket) {
        bucket.push(commit);
      } else {
        ticketGrouped.set(key, [commit]);
      }
      continue;
    }

    nonTicketCommits.push(commit);
  }

  const grouped = new Map<string, CommitRecord[]>(ticketGrouped);
  const rollingBuckets = buildNonTicketBuckets(nonTicketCommits);
  for (const bucket of rollingBuckets) {
    grouped.set(bucket.key, bucket.commits);
  }

  const chunks: CommitChunk[] = [];
  for (const [key, chunkCommits] of grouped.entries()) {
    chunkCommits.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    const title = chunkTitle(key, chunkCommits);
    const id = createHash('sha1').update(`${key}:${chunkCommits.map((c) => c.hash).join(',')}`).digest('hex');
    const ticketSet = new Set<string>();
    for (const commit of chunkCommits) {
      for (const ticket of commit.ticketIds) {
        ticketSet.add(ticket);
      }
    }

    chunks.push({
      id,
      title,
      area: chunkCommits[0]?.inferredArea ?? 'general',
      ticketIds: [...ticketSet],
      commits: chunkCommits,
      importanceScore: importanceScore(chunkCommits)
    });
  }

  chunks.sort((a, b) => a.commits[0].dateIso.localeCompare(b.commits[0].dateIso));
  return chunks;
}
