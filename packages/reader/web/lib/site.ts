// Access to the site model from Astro pages (build time only).
import { resolve } from 'node:path';
import { buildSiteModel, type SiteModel } from '../../src/site/model.ts';

/** Repository root: READER_ROOT, else two levels above tools/reader (Astro runs from tools/reader). */
export const REPO_ROOT = process.env.READER_ROOT ? resolve(process.env.READER_ROOT) : resolve(process.cwd(), '../..');

export function getSite(): SiteModel {
  return buildSiteModel({ root: REPO_ROOT, base: import.meta.env.BASE_URL.replace(/\/?$/, '/') });
}

export interface Current { book?: string; chapter?: string }
