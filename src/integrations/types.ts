export interface PullRequestMetadata {
  id: string;
  title: string;
  body: string;
  labels: string[];
  url: string;
  mergedAtIso?: string;
  commitHashes: string[];
}

export interface IssueMetadata {
  id: string;
  title: string;
  status?: string;
  url?: string;
}

export interface IntegrationBundle {
  pullRequests: PullRequestMetadata[];
  issues: IssueMetadata[];
}
