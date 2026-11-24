import { ConfigurationError } from '../errors.js';

export function missingPackage(packageName: string, error: unknown): ConfigurationError {
  const detail = error instanceof Error ? error.message : 'unknown error';
  return new ConfigurationError(`Could not load ${packageName}; install it to enable this provider (${detail})`);
}
