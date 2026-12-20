import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRoomLayout } from './schachTreffLayout.browser.mjs';

test('World Chat and Players navigation stay off when World flag is off', { timeout: 90000 }, () =>
  checkRoomLayout(true, true, false));

test('World Chat joins and posts in its own current v2 room, regardless of a foreign club ID', { timeout: 90000 }, () =>
  checkRoomLayout(true, true, true));

test('World Chat migration only seeds one open community, without changing Schach-Treff policy or RPCs', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261214230000_world_chat_room.sql', import.meta.url), 'utf8');
  assert.match(sql, /INSERT INTO public\.chess_clubs[\s\S]*VALUES \('world-chat', [^\n]+, 'ZZ', true, 'community'\)\s+ON CONFLICT \(slug\) DO NOTHING;/);
  assert.match(sql, /IF NOT EXISTS \([\s\S]*WHERE slug = 'world-chat' AND kind = 'community' AND is_open[\s\S]*RAISE EXCEPTION/);
  assert.doesNotMatch(sql, /chessaz-deutsch|create_club_invite|\b(?:UPDATE|DELETE|ALTER|DROP|GRANT|REVOKE)\b/i);
});
