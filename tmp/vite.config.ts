import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readLegalOperator } from './src/legal/readOperator.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'chessaz-build-commit',
    apply: 'build',
    configResolved(config) {
      // The public site never goes online without its Impressum and Datenschutz.
      if (process.env.VERCEL_ENV === 'production' && config.env.VITE_MAINTENANCE_MODE !== 'true' && !readLegalOperator(config.env))
        throw new Error('Impressum is incomplete: set VITE_LEGAL_NAME, VITE_LEGAL_STREET, VITE_LEGAL_CITY and VITE_LEGAL_EMAIL');
      if (process.env.VERCEL_ENV !== 'preview' ||
          !['qa/mobile-integrated', 'fix/mobile-gameplay-20261218'].includes(process.env.VERCEL_GIT_COMMIT_REF ?? '')) return;
      const required = ['VITE_SPIELTAG_ENABLED', 'VITE_PROFILE_V2', 'VITE_HOME_UNIFIED_CARD',
        'VITE_SCHACH_TREFF_V2', 'VITE_SCHACH_TREFF_VOICE_REVIEW', 'VITE_SCHACH_TREFF_CLUB_BOARD', 'VITE_SCHACH_TREFF_MODERATION_ENABLED'];
      const missing = required.filter(key => config.env[key] !== 'true');
      if (missing.length) throw new Error('Incomplete mobile QA: ' + missing.join(', '));
    },
    transformIndexHtml() {
      const commit = process.env.VERCEL_GIT_COMMIT_SHA;
      if (!commit || !/^[a-f0-9]{40}$/.test(commit)) return [];
      return [{ tag: 'meta', attrs: { name: 'chessaz-commit', content: commit }, injectTo: 'head' }];
    },
  }, {
    name: 'chessaz-qa-visible-first-paint',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (process.env.VERCEL_ENV !== 'preview' ||
            process.env.VERCEL_GIT_COMMIT_REF !== 'fix/mobile-gameplay-20261218') return html;
        // Inline boot UI can paint while generated entry styles fetch.
        return html.replace(/<link rel="stylesheet" crossorigin href="\/assets\/[^"]+\.css">/g,
          link => link.replace('>', ' media="print" data-qa-boot-style>'));
      },
    },
  }],
  base: '/',
})
