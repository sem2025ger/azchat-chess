import test from 'node:test';
import assert from 'node:assert/strict';
import {worldChatDesktopQaConfig, worldChatDesktopQaRef} from '../scripts/worldChatDesktopQa.mjs';

const qa = {VERCEL_ENV:'preview', VERCEL_GIT_COMMIT_REF:worldChatDesktopQaRef, VITE_SUPABASE_URL:'https://iukmpcytsuofqhxsumbu.supabase.co'};
test('World Chat desktop QA flag is confined to the exact preview ref', () => {
  const enabled = worldChatDesktopQaConfig(qa);
  assert.equal(enabled.VITE_WORLD_CHAT_ENABLED,'true');
  assert.equal(enabled.VITE_SCHACH_TREFF_V2,'true');
  assert.equal(enabled.VITE_SCHACH_TREFF_CLUB_BOARD,'false');
  assert.equal(enabled.VITE_VORBEREITUNG_ENABLED,'false');
  assert.equal(enabled.VITE_SPIELER_V1_ENABLED,'false');
  assert.equal(enabled.VITE_SERVER_URL,'https://chessaz-deutsch-qa-api.onrender.com');
  for (const env of [{...qa,VERCEL_ENV:'production'},{...qa,VERCEL_GIT_COMMIT_REF:'main'},{...qa,VERCEL_GIT_COMMIT_REF:worldChatDesktopQaRef+'-other'},{}]) {
    assert.equal(worldChatDesktopQaConfig(env),undefined);
  }
  assert.throws(()=>worldChatDesktopQaConfig({...qa,VITE_SUPABASE_URL:undefined}),/requires the QA Supabase/);
});
test('World Chat QA callback uses only a valid isolated branch host', () => {
  assert.equal(worldChatDesktopQaConfig({...qa,VERCEL_BRANCH_URL:'chessaz-preview-workspace-git-world-qa-semov20207-3068s-projects.vercel.app'}).VITE_QA_AUTH_BRANCH_ORIGIN,'https://chessaz-preview-workspace-git-world-qa-semov20207-3068s-projects.vercel.app');
  assert.equal(worldChatDesktopQaConfig({...qa,VERCEL_BRANCH_URL:'chessaz-preview-workspace-git-main-semov20207-3068s-projects.vercel.app'}).VITE_QA_AUTH_BRANCH_ORIGIN,undefined);
});
