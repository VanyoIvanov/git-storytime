import { createHash } from 'node:crypto';
import * as vscode from 'vscode';

interface CachedValue<T> {
  createdAt: number;
  value: T;
}

export class SummaryCache {
  private readonly namespace = 'gitStorytime.cache';

  public constructor(private readonly state: vscode.Memento, private readonly ttlHours: number) {}

  public key(parts: string[]): string {
    return createHash('sha256').update(parts.join('|')).digest('hex');
  }

  public get<T>(key: string): T | undefined {
    const cacheKey = `${this.namespace}.${key}`;
    const cached = this.state.get<CachedValue<T>>(cacheKey);
    if (!cached) {
      return undefined;
    }

    const ttlMs = this.ttlHours * 60 * 60 * 1000;
    if (Date.now() - cached.createdAt > ttlMs) {
      void this.state.update(cacheKey, undefined);
      return undefined;
    }

    return cached.value;
  }

  public async set<T>(key: string, value: T): Promise<void> {
    const cacheKey = `${this.namespace}.${key}`;
    const payload: CachedValue<T> = {
      createdAt: Date.now(),
      value
    };
    await this.state.update(cacheKey, payload);
  }
}
