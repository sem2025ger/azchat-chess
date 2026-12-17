import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveConfig} from 'vite';
test('integrated preview rejects every missing mobile module and leaves other branches alone', async () => {
  const prior = process.env;
  const keys = ['VITE_SPIELTAG_ENABLED','VITE_PROFILE_V2','VITE_HOME_UNIFIED_CARD',
    'VITE_SCHACH_TREFF_V2','VITE_SCHACH_TREFF_VOICE_REVIEW','VITE_SCHACH_TREFF_CLUB_BOARD', 'VITE_SCHACH_TREFF_MODERATION_ENABLED'];
  try {
    process.env = {...prior, VERCEL_ENV:'preview', VERCEL_GIT_COMMIT_REF:'qa/mobile-integrated'};
    for (const key of keys) process.env[key]='true';
    const build = () => resolveConfig({envFile:false,logLevel:'silent'},'build');
    await build();
    for (const key of keys) {
      process.env[key]='false';
      await assert.rejects(build,new RegExp('Incomplete mobile QA: '+key));
      process.env[key]='true';
    }
    process.env.VITE_PROFILE_V2='false';
    process.env.VERCEL_GIT_COMMIT_REF='other';
    await build();
  } finally { process.env=prior; }
});
