import * as vscode from 'vscode';
import { StorytimeSettings } from './types';

export function readSettings(): StorytimeSettings {
  const cfg = vscode.workspace.getConfiguration('gitStorytime');

  return {
    aiProvider: cfg.get<'none' | 'openai'>('ai.provider', 'none'),
    openaiApiKey: cfg.get<string>('ai.openaiApiKey', '').trim(),
    openaiModel: cfg.get<string>('ai.openaiModel', 'gpt-4.1-mini').trim(),
    qaPass: cfg.get<boolean>('ai.qaPass', true),
    includeDiffs: cfg.get<boolean>('privacy.includeDiffs', false),
    maxDiffChars: cfg.get<number>('privacy.maxDiffChars', 2000),
    redactPatterns: cfg.get<string[]>('privacy.redactPatterns', []),
    allowedPaths: cfg.get<string[]>('privacy.allowedPaths', []),
    blockedPaths: cfg.get<string[]>('privacy.blockedPaths', []),
    githubIntegrationEnabled: cfg.get<boolean>('integrations.github.enabled', false),
    githubToken: cfg.get<string>('integrations.github.token', '').trim(),
    issueIntegrationEnabled: cfg.get<boolean>('integrations.issues.enabled', false),
    maxCommits: cfg.get<number>('pipeline.maxCommits', 300),
    cacheTtlHours: cfg.get<number>('pipeline.cacheTtlHours', 168)
  };
}
