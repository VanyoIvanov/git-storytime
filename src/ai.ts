import { z } from 'zod';
import { ChunkSummary, CommitChunk, NarrativeSections, ReportRange, StorytimeSettings } from './types';

interface OpenAiMessage {
  role: 'system' | 'user';
  content: string;
}

interface ChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

const chunkSummarySchema = z
  .object({
    summary: z.string().min(1),
    highlights: z.array(z.string()).default([])
  })
  .strict();

const narrativeSchema = z
  .object({
    highlights: z.array(z.string()),
    shippedFeatures: z.array(z.string()),
    fixes: z.array(z.string()),
    techDebt: z.array(z.string()),
    risks: z.array(z.string()),
    nextSteps: z.array(z.string())
  })
  .strict();

function extractJson(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]+?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || firstBrace >= lastBrace) {
    return undefined;
  }

  const jsonText = candidate.slice(firstBrace, lastBrace + 1);

  try {
    return JSON.parse(jsonText) as unknown;
  } catch {
    return undefined;
  }
}

function trimList(items: string[], maxItems: number): string[] {
  return items.map((item) => item.trim()).filter(Boolean).slice(0, maxItems);
}

function summarizeLocally(chunk: CommitChunk): { summary: string; highlights: string[] } {
  const uniqueMessages = [...new Set(chunk.commits.map((c) => c.message.trim()).filter(Boolean))].slice(0, 3);
  const summary = uniqueMessages.length > 0
    ? uniqueMessages.join('; ')
    : `Updates across ${chunk.commits.length} commits in ${chunk.area}.`;
  const highlights = uniqueMessages.slice(0, 3);
  return {
    summary,
    highlights
  };
}

function composeLocally(summaries: ChunkSummary[]): NarrativeSections {
  const highlights = summaries.flatMap((s) => s.highlights).slice(0, 8);
  const shippedFeatures = summaries
    .filter((s) => /\b(feat|feature|add|introduce|implement|support|ship)\b/i.test(s.summary))
    .map((s) => s.summary)
    .slice(0, 10);
  const fixes = summaries
    .filter((s) => /\b(fix|bug|error|regression|hotfix|patch)\b/i.test(s.summary))
    .map((s) => s.summary)
    .slice(0, 10);
  const techDebt = summaries
    .filter((s) => /\b(refactor|cleanup|chore|debt|migrate|lint|format|optimi[sz]e)\b/i.test(s.summary))
    .map((s) => s.summary)
    .slice(0, 10);

  return {
    highlights: highlights.length > 0 ? highlights : summaries.slice(0, 6).map((s) => s.summary),
    shippedFeatures,
    fixes,
    techDebt,
    risks: [],
    nextSteps: []
  };
}

async function callOpenAi(settings: StorytimeSettings, messages: OpenAiMessage[]): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiApiKey}`
    },
    body: JSON.stringify({
      model: settings.openaiModel,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages
    })
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`OpenAI request failed: ${response.status} ${body}`);
  }

  const json = (await response.json()) as ChatResponse;
  const content = json.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenAI response did not include content.');
  }

  return content;
}

function aiEnabled(settings: StorytimeSettings): boolean {
  return settings.aiProvider === 'openai' && settings.openaiApiKey.trim().length > 0;
}

export async function summarizeChunk(
  chunk: CommitChunk,
  settings: StorytimeSettings
): Promise<{ summary: string; highlights: string[] }> {
  if (!aiEnabled(settings)) {
    return summarizeLocally(chunk);
  }

  const evidence = chunk.commits.map((commit) => ({
    hash: commit.shortHash,
    message: commit.message,
    files: commit.files.slice(0, 12),
    ticketIds: commit.ticketIds,
    additions: commit.additions,
    deletions: commit.deletions,
    diffSnippet: commit.diffSnippet
  }));

  const prompt = [
    'Summarize the engineering work in this chunk.',
    'Use only the provided evidence and avoid unsupported claims.',
    'Return strict JSON: {"summary": string, "highlights": string[]}.',
    'Highlights: 1-3 concise bullet-style strings.',
    `Chunk title: ${chunk.title}`,
    `Area: ${chunk.area}`,
    `Importance score: ${chunk.importanceScore}`,
    `Tickets: ${chunk.ticketIds.join(', ') || 'none'}`,
    `Evidence JSON: ${JSON.stringify(evidence)}`
  ].join('\n');

  try {
    const content = await callOpenAi(settings, [
      {
        role: 'system',
        content: 'You are a precise engineering summarizer. Never invent facts. Output only valid JSON.'
      },
      {
        role: 'user',
        content: prompt
      }
    ]);

    const parsed = chunkSummarySchema.safeParse(extractJson(content));
    if (parsed.success) {
      return {
        summary: parsed.data.summary.trim(),
        highlights: trimList(parsed.data.highlights, 3)
      };
    }
  } catch {
    // Fall back to local behavior when AI fails.
  }

  return summarizeLocally(chunk);
}

export async function composeNarrative(
  summaries: ChunkSummary[],
  range: ReportRange,
  settings: StorytimeSettings
): Promise<NarrativeSections> {
  if (!aiEnabled(settings)) {
    return composeLocally(summaries);
  }

  const prompt = [
    'Compose a structured sprint/month engineering narrative from chunk summaries.',
    'Use only the evidence implied by summaries and avoid unsupported claims.',
    'Return strict JSON with keys:',
    '{"highlights": string[], "shippedFeatures": string[], "fixes": string[], "techDebt": string[], "risks": string[], "nextSteps": string[]}.',
    'Use concise bullet-like lines with explicit technical language.',
    `Range: ${range.label} (${range.fromIso} to ${range.untilIso})`,
    `Chunk summaries JSON: ${JSON.stringify(summaries)}`
  ].join('\n');

  try {
    const content = await callOpenAi(settings, [
      {
        role: 'system',
        content: 'You are a staff engineer writing factual delivery reports. Output only valid JSON.'
      },
      {
        role: 'user',
        content: prompt
      }
    ]);

    const parsed = narrativeSchema.safeParse(extractJson(content));
    if (parsed.success) {
      return {
        highlights: trimList(parsed.data.highlights, 8),
        shippedFeatures: trimList(parsed.data.shippedFeatures, 12),
        fixes: trimList(parsed.data.fixes, 12),
        techDebt: trimList(parsed.data.techDebt, 12),
        risks: trimList(parsed.data.risks, 8),
        nextSteps: trimList(parsed.data.nextSteps, 8)
      };
    }
  } catch {
    // Use deterministic local output if AI call fails.
  }

  return composeLocally(summaries);
}

export async function qaAdjustMarkdown(
  markdown: string,
  summaries: ChunkSummary[],
  settings: StorytimeSettings
): Promise<string> {
  if (!settings.qaPass || !aiEnabled(settings)) {
    return markdown;
  }

  const prompt = [
    'Review the markdown report and remove/rewrite any unsupported claims.',
    'Only use provided evidence. Keep structure and headings unchanged where possible.',
    'Return strict JSON: {"markdown": string, "flags": string[]}.',
    `Evidence JSON: ${JSON.stringify(summaries.map((s) => ({
      title: s.title,
      summary: s.summary,
      evidence: s.evidence
    })))}\n`,
    'Report markdown:',
    markdown
  ].join('\n\n');

  try {
    const reviewed = await callOpenAi(settings, [
      {
        role: 'system',
        content: 'You are a strict factual QA editor for engineering reports.'
      },
      {
        role: 'user',
        content: prompt
      }
    ]);

    const reviewedSchema = z
      .object({
        markdown: z.string().min(1),
        flags: z.array(z.string()).default([])
      })
      .strict();

    const parsed = reviewedSchema.safeParse(extractJson(reviewed));
    if (!parsed.success) {
      return markdown;
    }

    return parsed.data.markdown.trim() || markdown;
  } catch {
    return markdown;
  }
}
