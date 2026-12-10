/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Builds in the practice event's screens; for automated tests only. */
  readonly VITE_ENABLE_TEST_EVENTS?: string;
}
