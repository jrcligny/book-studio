/// <reference types="astro/client" />
/// <reference path="../../../../packages/anchoring/src/diff-match-patch.d.ts" />

import type { AppConfig } from '../../../config/config.ts';

declare global {
  namespace App {
    interface Locals {
      config: AppConfig;
    }
  }
}

export {};
