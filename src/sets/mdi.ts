import { IconifyProvider } from '../providers/IconifyProvider.js';
import { missingPackage } from './loadError.js';

/**
 * `mdi-alien` from `@iconify-json/mdi` (Apache-2.0). The data (about 3 MB) is loaded with a
 * dynamic import, so bundlers put it in its own chunk, fetched only when this is called.
 */
export async function loadMaterialDesignIcons(): Promise<IconifyProvider> {
  try {
    const { icons } = await import('@iconify-json/mdi');
    return new IconifyProvider({ name: 'mdi', prefix: 'mdi-', iconSet: icons });
  } catch (error) {
    throw missingPackage('@iconify-json/mdi', error);
  }
}
