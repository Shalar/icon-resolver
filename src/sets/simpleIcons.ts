import { IconifyProvider } from '../providers/IconifyProvider.js';
import { missingPackage } from './loadError.js';

/**
 * `si-portainer` from `@iconify-json/simple-icons` (CC0-1.0; brand trademarks still apply).
 * The data (about 4.6 MB) is loaded with a dynamic import into its own chunk.
 */
export async function loadSimpleIcons(): Promise<IconifyProvider> {
  try {
    const { icons } = await import('@iconify-json/simple-icons');
    return new IconifyProvider({ name: 'simple-icons', prefix: 'si-', iconSet: icons });
  } catch (error) {
    throw missingPackage('@iconify-json/simple-icons', error);
  }
}
