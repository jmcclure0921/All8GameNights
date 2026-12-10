export const integrationEnvironment = {
  url: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
  /** The same organiser PIN the local Edge Functions were started with (default 1234). */
  organiserPin: process.env.ORGANISER_PIN || '1234',
  /** Direct database access for tests that inspect or prepare rows (local stack only). */
  databaseUrl: process.env.TEST_DATABASE_URL,
};

/** True when the local functions can be called and tournaments created. */
export const functionsConfigured = Boolean(
  integrationEnvironment.url &&
  integrationEnvironment.publishableKey &&
  integrationEnvironment.organiserPin,
);

/** True when, in addition, the database can be reached directly. */
export const databaseConfigured = Boolean(
  functionsConfigured && integrationEnvironment.databaseUrl,
);
