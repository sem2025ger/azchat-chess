import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const socket = readFileSync(new URL('../src/context/SocketContext.tsx', import.meta.url), 'utf8');
const play = readFileSync(new URL('../src/screens/PlayScreen.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/ArenaPlayPanel.css', import.meta.url), 'utf8');

test('unauthorized game socket refreshes credentials at most once, retaining server-side verification', () => {
  assert.match(socket, /let recoveryAttempted = false/);
  assert.match(socket, /!recoveryAttempted && sessionRef\.current/);
  assert.match(socket, /await supabase\.auth\.refreshSession\(\)/);
  assert.match(socket, /newSocket\.connect\(\)/);
  assert.match(socket, /setAuthError\('unauthorized'\)/);
});

test('desktop friend game waits for socket connectivity with bounded cancellation rather than instant failure', () => {
  assert.match(play, /waitingForFriendSocket/);
  assert.match(play, /if \(!waitingForFriendSocket \|\| !socket \|\| !isConnected\) return/);
  assert.match(play, /socket\.emit\('create_private_room'/);
  assert.doesNotMatch(play, /if \(!socket \|\| !isConnected\) \{ setJoinError\('Connection not ready/);
  assert.match(play, /65000/);
});

test('graphite palette remains limited to desktop arena panel styling', () => {
  assert.match(css, /\.arena-play-panel\s*\{[^}]*background:#141718/);
  assert.match(css, /\.arena-lobby-action\s*\{[^}]*background:linear-gradient\(180deg,#41464e 0%,#2a2e34 46%,#1e2125 54%,#30353b 100%\)/);
  assert.match(css, /\.arena-start-game\s*\{[^}]*text-transform:none/);
  assert.match(css, /@media \(min-width:768px\) and \(prefers-reduced-motion:no-preference\)\s*\{\s*\.arena-play-panel \.arena-start-game \{ animation:arenaStartPremiumShift/);
  assert.doesNotMatch(css, /\.mobile-arena-/);
  const panel = readFileSync(new URL('../src/components/ArenaPlayPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /return mobile \? <MobileArenaPlayPanel \{\.\.\.props\} \/> : <DesktopArenaPlayPanel/);
});
