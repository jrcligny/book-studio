/// <reference types="astro/client" />

import type { AppConfig } from '../../../config/config.ts';

declare global {
  namespace App {
    interface Locals {
      config: AppConfig;
    }
  }
}

export {};
