// This QA-only branch must never produce a production deployment.
if (process.env.VERCEL_ENV !== 'preview') {
  console.error('Desktop reconciliation only builds for Vercel Preview.');
  process.exit(1);
}
Object.assign(process.env, {
  VITE_MAINTENANCE_MODE: 'false',
  VITE_SERVER_URL: 'https://chessaz-deutsch-qa-api.onrender.com',
  VITE_SUPABASE_URL: 'https://iukmpcytsuofqhxsumbu.supabase.co',
  VITE_SENTRY_DSN: '',
  VITE_CLUBS_NRW_ENABLED: 'true',
  VITE_NRW_REGION_MAP_ENABLED: 'true',
  VITE_SPIELER_V1_ENABLED: 'true',
  VITE_POSITION_SEARCH_ENABLED: 'true',
  VITE_VORBEREITUNG_ENABLED: 'true',
  VITE_AI_COACH_ENABLED: 'true',
});
await import('./buildQaPreview.mjs');
