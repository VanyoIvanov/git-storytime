import * as vscode from 'vscode';
import { readSettings } from './config';
import { generateStoryReport } from './report';
import { pickReportRange } from './timeRange';
import { StoryReport } from './types';

const LAST_REPORT_KEY = 'gitStorytime.lastReport';

async function pickRepoPath(): Promise<string | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (folders.length === 1) {
    return folders[0].uri.fsPath;
  }

  if (folders.length > 1) {
    const pick = await vscode.window.showQuickPick(
      folders.map((folder) => ({
        label: folder.name,
        description: folder.uri.fsPath,
        value: folder.uri.fsPath
      })),
      { title: 'Git Storytime: Pick workspace folder' }
    );

    return pick?.value;
  }

  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    title: 'Git Storytime: Select a git repository folder'
  });

  return picked?.[0]?.fsPath;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderList(items: string[]): string {
  if (items.length === 0) {
    return '<li>(none)</li>';
  }
  return items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
}

function renderPreviewHtml(report: StoryReport): string {
  const chunkHtml = report.chunkSummaries
    .map((chunk) => {
      const evidence = chunk.evidence
        .map(
          (item) =>
            `<li><code>${escapeHtml(item.hash)}</code> ${escapeHtml(item.message)} <span class="muted">(+${item.additions}/-${item.deletions})</span></li>`
        )
        .join('');

      return [
        '<article class="chunk">',
        `<h3>${escapeHtml(chunk.title)}</h3>`,
        `<p class="meta">Area: ${escapeHtml(chunk.area)} | Importance: ${chunk.importanceScore.toFixed(2)}</p>`,
        `<p>${escapeHtml(chunk.summary)}</p>`,
        '<details>',
        '<summary>Evidence</summary>',
        `<ul>${evidence || '<li>(none)</li>'}</ul>`,
        '</details>',
        '</article>'
      ].join('');
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Git Storytime Preview</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 16px; color: var(--vscode-foreground); }
    h1,h2,h3 { margin: 0 0 8px; }
    section { margin: 0 0 20px; }
    .meta { color: var(--vscode-descriptionForeground); margin: 0 0 6px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .card, .chunk { border: 1px solid var(--vscode-editorWidget-border); border-radius: 8px; padding: 12px; background: var(--vscode-editor-background); }
    .muted { color: var(--vscode-descriptionForeground); }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid var(--vscode-editorWidget-border); border-radius: 8px; padding: 12px; }
    ul { margin: 0; padding-left: 20px; }
  </style>
</head>
<body>
  <section>
    <h1>Git Storytime Report</h1>
    <p class="meta">${escapeHtml(report.repoPath)}</p>
    <p class="meta">${escapeHtml(report.range.label)} (${escapeHtml(report.range.fromIso)} -> ${escapeHtml(report.range.untilIso)})</p>
  </section>

  <section>
    <h2>Metrics</h2>
    <div class="grid">
      <div class="card"><strong>Commits scanned</strong><div>${report.metrics.commitCount}</div></div>
      <div class="card"><strong>After filtering</strong><div>${report.metrics.filteredCommitCount}</div></div>
      <div class="card"><strong>Chunks</strong><div>${report.metrics.chunkCount}</div></div>
      <div class="card"><strong>Unique files</strong><div>${report.metrics.filesTouched}</div></div>
      <div class="card"><strong>Additions</strong><div>${report.metrics.additions}</div></div>
      <div class="card"><strong>Deletions</strong><div>${report.metrics.deletions}</div></div>
    </div>
  </section>

  <section>
    <h2>Highlights</h2>
    <ul>${renderList(report.sections.highlights)}</ul>
  </section>

  <section>
    <h2>Shipped Features</h2>
    <ul>${renderList(report.sections.shippedFeatures)}</ul>
  </section>

  <section>
    <h2>Fixes</h2>
    <ul>${renderList(report.sections.fixes)}</ul>
  </section>

  <section>
    <h2>Tech Debt</h2>
    <ul>${renderList(report.sections.techDebt)}</ul>
  </section>

  <section>
    <h2>Risks</h2>
    <ul>${renderList(report.sections.risks)}</ul>
  </section>

  <section>
    <h2>Next Steps</h2>
    <ul>${renderList(report.sections.nextSteps)}</ul>
  </section>

  <section>
    <h2>Cluster Summaries</h2>
    ${chunkHtml || '<p>(none)</p>'}
  </section>

  <section>
    <h2>Raw Markdown</h2>
    <pre>${escapeHtml(report.markdown)}</pre>
  </section>
</body>
</html>`;
}

async function openReportPreview(report: StoryReport): Promise<void> {
  const panel = vscode.window.createWebviewPanel(
    'gitStorytimePreview',
    `Git Storytime: ${report.range.label}`,
    vscode.ViewColumn.One,
    {
      enableScripts: false,
      retainContextWhenHidden: true
    }
  );

  panel.webview.html = renderPreviewHtml(report);
}

function reportDateLabel(report: StoryReport): string {
  return report.generatedAtIso.slice(0, 10);
}

export function activate(context: vscode.ExtensionContext): void {
  const generateDisposable = vscode.commands.registerCommand('gitStorytime.generateReport', async () => {
    const repoPath = await pickRepoPath();
    if (!repoPath) {
      return;
    }

    const range = await pickReportRange();
    if (!range) {
      return;
    }

    const settings = readSettings();

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Git Storytime: generating report...'
      },
      async () => {
        try {
          const report = await generateStoryReport(repoPath, range, settings, context);
          await context.workspaceState.update(LAST_REPORT_KEY, report);
          await openReportPreview(report);
          vscode.window.showInformationMessage(
            `Git Storytime generated ${report.chunkSummaries.length} chunk summaries for ${range.label}.`
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          vscode.window.showErrorMessage(`Git Storytime failed: ${message}`);
        }
      }
    );
  });

  const exportDisposable = vscode.commands.registerCommand('gitStorytime.exportLastReport', async () => {
    const report = context.workspaceState.get<StoryReport>(LAST_REPORT_KEY);
    if (!report) {
      vscode.window.showWarningMessage('No report generated yet. Run "Git Storytime: Generate Report" first.');
      return;
    }

    const defaultName = `git-storytime-${reportDateLabel(report)}.md`;
    const basePath = vscode.workspace.workspaceFolders?.[0]?.uri;
    const target = await vscode.window.showSaveDialog({
      title: 'Export Git Storytime Markdown report',
      defaultUri: basePath ? vscode.Uri.joinPath(basePath, defaultName) : undefined,
      filters: {
        Markdown: ['md']
      }
    });

    if (!target) {
      return;
    }

    await vscode.workspace.fs.writeFile(target, Buffer.from(report.markdown, 'utf8'));
    vscode.window.showInformationMessage(`Git Storytime report exported to ${target.fsPath}`);
  });

  context.subscriptions.push(generateDisposable, exportDisposable);
}

export function deactivate(): void {
  // no-op
}
