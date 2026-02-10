import { IntegrationBundle } from './types';

export interface IntegrationRequest {
  repoPath: string;
  ticketIds: string[];
  commitHashes: string[];
}

export interface IntegrationSettings {
  githubEnabled: boolean;
  githubToken: string;
  issueTrackerEnabled: boolean;
}

export async function fetchIntegrationData(
  _request: IntegrationRequest,
  _settings: IntegrationSettings
): Promise<IntegrationBundle> {
  // Scaffolding only. Adapters can be plugged in later without changing report pipeline contracts.
  return {
    pullRequests: [],
    issues: []
  };
}
