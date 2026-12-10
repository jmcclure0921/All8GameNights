// Types for devices.mjs, so TypeScript callers (the end-to-end harness) are checked.
import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';

export interface Device {
  context: BrowserContext;
  page: Page;
}

interface Tournament {
  code: string;
  adminToken: string;
}

export function joinByCode(page: Page, code: string): Promise<void>;
export function openAdmin(
  browser: Browser,
  tournament: Tournament,
  contextOptions?: BrowserContextOptions,
): Promise<Device>;
export function openPlayer(
  browser: Browser,
  tournament: Pick<Tournament, 'code'>,
  playerToken?: string,
  contextOptions?: BrowserContextOptions,
): Promise<Device>;
export function openDisplay(
  browser: Browser,
  tournament: Pick<Tournament, 'code'>,
  contextOptions?: BrowserContextOptions,
): Promise<Device>;
export function checkInPhone(
  browser: Browser,
  tournament: Pick<Tournament, 'code'>,
  name: string,
  contextOptions?: BrowserContextOptions,
): Promise<Device>;
export function uniqueName(label: string): string;
