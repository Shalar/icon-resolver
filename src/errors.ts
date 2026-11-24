/** Thrown for mistakes in resolver or provider configuration. Bad icon strings never throw. */
export class ConfigurationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}
