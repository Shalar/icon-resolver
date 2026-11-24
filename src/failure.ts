import type { FailureReason, ProviderFailure } from './types.js';

export function fail(reason: FailureReason, message?: string): ProviderFailure {
  return message === undefined ? { kind: 'failure', reason } : { kind: 'failure', reason, message };
}

export function isFailure(value: unknown): value is ProviderFailure {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'failure';
}
