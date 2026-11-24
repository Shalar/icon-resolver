export { BUILTIN_FALLBACK_ICON } from './builtinIcon.js';
export { getDefaultProviders, type DefaultProviderOptions } from './defaults.js';
export { ConfigurationError } from './errors.js';
export { IconResolver } from './IconResolver.js';
export { CustomProvider, type CustomIconLookup } from './providers/CustomProvider.js';
export { DirectUrlProvider } from './providers/DirectUrlProvider.js';
export { EmojiProvider, type EmojiProviderOptions } from './providers/EmojiProvider.js';
export { BUILT_IN_FAVICON_APIS, FaviconApiProvider, type FaviconApiProviderOptions } from './providers/FaviconApiProvider.js';
export { FaviconProvider } from './providers/FaviconProvider.js';
export {
  FontAwesomeProvider,
  readFontAwesomeLicense,
  type FontAwesomeCreateOptions,
  type FontAwesomeLicenseStatus,
  type FontAwesomeProviderOptions,
  type LicenseFetch,
} from './providers/FontAwesomeProvider.js';
export { GenerativeProvider } from './providers/GenerativeProvider.js';
export { IconifyProvider, type IconifyProviderOptions } from './providers/IconifyProvider.js';
export { LocalImageProvider, type LocalImageProviderOptions } from './providers/LocalImageProvider.js';
export { RemoteIconSetProvider, type RemoteIconSet, type RemoteIconSetProviderOptions } from './providers/RemoteIconSetProvider.js';
export { FAVICON_PATHS } from './providers/FaviconProvider.js';
export { isValidCacheKey } from './cacheKey.js';
export {
  DashboardIconsProvider,
  SelfHstProvider,
  SlugImageProvider,
  type ImageFormat,
  type SlugImageProviderOptions,
} from './providers/SlugImageProvider.js';
export { UrlGuard, type UrlGuardOptions } from './safety/urlGuard.js';
export type {
  FailureReason,
  IconContext,
  IconExplanation,
  IconProvider,
  IconResolverOptions,
  ProviderFailure,
  ProviderResult,
  RemoteSource,
  ResolvedIcon,
  ResolvedIconKind,
} from './types.js';
