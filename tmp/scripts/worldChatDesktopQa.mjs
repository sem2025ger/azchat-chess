// Builds of any other ref or Vercel environment keep their original configuration.
export const worldChatDesktopQaRef = 'qa/world-chat-desktop-20261220';
const stableQaBranchHost = /^chessaz-preview-workspace-git-(?!main-)[a-z0-9-]+-semov20207-3068s-projects\.vercel\.app$/;

export function worldChatDesktopQaConfig(env) {
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== worldChatDesktopQaRef) return undefined;
  if (env.VITE_SUPABASE_URL !== 'https://iukmpcytsuofqhxsumbu.supabase.co') {
    throw new Error('World Chat QA Preview requires the QA Supabase endpoint.');
  }
  // Match the accepted QA baseline except for World Chat and the temporary Club Board pause.
  const baseline = {
  "VITE_SPIELTAG_ENABLED": "true",
  "VITE_SPIELTAG_LAUNCH_PREVIEW": "true",
  "VITE_INDIVIDUAL_TOURNAMENTS_LIVE_ENABLED": "true",
  "VITE_TEAM_TOURNAMENTS_ENABLED": "true",
  "VITE_TEAM_TOURNAMENTS_M3_ENABLED": "true",
  "VITE_MAINTENANCE_MODE": "false",
  "VITE_SERVER_URL": "https://chessaz-deutsch-qa-api.onrender.com",
  "VITE_CHESSAZ_MULTIVERSE": "true",
  "VITE_COMPUTER_PLAY_V2": "true",
  "VITE_LIVE_CLOCK_V2": "true",
  "VITE_LIVE_MOVE_GUARD": "true",
  "VITE_AI_ORGANIZER_ENABLED": "true",
  "VITE_SCHACH_TREFF_CLUB_BOARD": "false",
  "VITE_SCHACH_TREFF_VOICE_REVIEW": "true",
  "VITE_SCHACH_TREFF_V2": "true",
  "VITE_SCHACH_TREFF_MODERATION_ENABLED": "true",
  "VITE_PROFILE_V2": "true",
  "VITE_HOME_UNIFIED_CARD": "true",
  // Opponent preparation and game search are paused; the project settings still switch them on.
  "VITE_VORBEREITUNG_ENABLED": "false",
  "VITE_SPIELER_V1_ENABLED": "false"
};
  const config = {...baseline, VITE_WORLD_CHAT_ENABLED:'true'};
  if (stableQaBranchHost.test(env.VERCEL_BRANCH_URL ?? '')) {
    config.VITE_QA_AUTH_BRANCH_ORIGIN = 'https://' + env.VERCEL_BRANCH_URL;
  }
  return config;
}
