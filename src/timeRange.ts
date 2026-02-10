import * as vscode from 'vscode';
import { ReportRange } from './types';

function toIsoDayStart(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0));
  return d.toISOString();
}

function toIsoDayEnd(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59));
  return d.toISOString();
}

function dateFromInput(input: string): Date | undefined {
  const trimmed = input.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return undefined;
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export async function pickReportRange(): Promise<ReportRange | undefined> {
  const option = await vscode.window.showQuickPick(
    [
      { label: 'Last sprint (14 days)', value: 'lastSprint' as const },
      { label: 'Last month (30 days)', value: 'lastMonth' as const },
      { label: 'Custom range', value: 'custom' as const }
    ],
    { title: 'Git Storytime: Pick a time range' }
  );

  if (!option) {
    return undefined;
  }

  const now = new Date();

  if (option.value === 'lastSprint') {
    const from = new Date(now);
    from.setUTCDate(now.getUTCDate() - 14);
    return {
      fromIso: toIsoDayStart(from),
      untilIso: toIsoDayEnd(now),
      label: 'Last sprint (14 days)'
    };
  }

  if (option.value === 'lastMonth') {
    const from = new Date(now);
    from.setUTCDate(now.getUTCDate() - 30);
    return {
      fromIso: toIsoDayStart(from),
      untilIso: toIsoDayEnd(now),
      label: 'Last month (30 days)'
    };
  }

  const fromText = await vscode.window.showInputBox({
    title: 'Custom range',
    prompt: 'Start date (YYYY-MM-DD)',
    validateInput: (value) => (dateFromInput(value) ? undefined : 'Use format YYYY-MM-DD')
  });

  if (!fromText) {
    return undefined;
  }

  const untilText = await vscode.window.showInputBox({
    title: 'Custom range',
    prompt: 'End date (YYYY-MM-DD)',
    validateInput: (value) => (dateFromInput(value) ? undefined : 'Use format YYYY-MM-DD')
  });

  if (!untilText) {
    return undefined;
  }

  const fromDate = dateFromInput(fromText);
  const untilDate = dateFromInput(untilText);

  if (!fromDate || !untilDate || fromDate > untilDate) {
    vscode.window.showErrorMessage('Invalid custom range. Ensure start date is before end date.');
    return undefined;
  }

  return {
    fromIso: toIsoDayStart(fromDate),
    untilIso: toIsoDayEnd(untilDate),
    label: `${fromText} to ${untilText}`
  };
}
