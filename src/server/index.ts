import { readFontAwesomeLicense } from '../providers/FontAwesomeProvider.js';

export { discoverIconLinks } from './discover.js';
export { HostPolicy, isPrivateAddress, type HostLookup, type HostPolicyOptions } from './hostPolicy.js';
export {
  IconFetcher,
  iconResponseHeaders,
  type FetchLike,
  type IconFetcherOptions,
  type WarmResult,
  type WarmStatus,
} from './IconFetcher.js';
export {
  loadLocalImageProvider,
  scanIconFolder,
  type LoadLocalImageProviderOptions,
  type LocalIconFolder,
  type LocalIconFolderRefresh,
} from './localFolder.js';
export { sniffImageType } from './sniff.js';
export { findSvgActiveContent, prepareSvg, type PreparedSvg } from './svgSafety.js';
export { FileSystemIconStore, MemoryIconStore, type IconStore, type StoredIcon } from './stores.js';

/** Reads the Font Awesome licence (Kit code) from `process.env`. */
export function fontAwesomeLicenseFromEnv(variableName = 'FONTAWESOME_LICENSE'): string | undefined {
  return readFontAwesomeLicense(process.env, variableName);
}
