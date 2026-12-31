export function isPulseDemo(flag: unknown, api: unknown, db: unknown, hostname: string, search: string) {
  return flag === 'true' && api === 'https://chessaz-deutsch-qa-api.onrender.com'
    && db === 'https://iukmpcytsuofqhxsumbu.supabase.co'
    && /^chessaz-preview-workspace-[a-z0-9-]+-semov20207-3068s-projects\.vercel\.app$/.test(hostname)
    && new URLSearchParams(search).get('pulse-demo') === '1';
}
export const pulseDemo = () => typeof location !== 'undefined' && isPulseDemo(import.meta.env.VITE_CHESSAZ_PULSE_DEMO,
  import.meta.env.VITE_SERVER_URL, import.meta.env.VITE_SUPABASE_URL, location.hostname, location.search);
