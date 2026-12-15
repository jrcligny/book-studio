/// <reference types="astro/client" />
/// <reference path="../../../packages/anchoring/src/diff-match-patch.d.ts" />

import type { AppConfig } from './lib/config.ts';

declare global {
  namespace App {
    interface Locals {
      config: AppConfig;
    }
  }
}

export {};
