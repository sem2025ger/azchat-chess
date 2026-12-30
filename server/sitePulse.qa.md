# ChessAZ Pulse QA

Default off. Isolated QA project only, one API instance. No schema or clock changes.
Use the existing Schachspur migration and disposable, informed QA players, never production data.

- Server: CHESSAZ_PULSE_QA=true, PULSE_OWNER_ID (verified, nonanonymous QA user UUID),
  PULSE_QA_PLAYERS (comma-separated 2–32 test UUIDs excluding owner). Use the existing
  Supabase service client on the server only. Without test players only totals are shown.
- Frontend: VITE_CHESSAZ_PULSE_QA=true, VITE_SCHACHSPUR=true, Treff V2 on,
  VITE_SERVER_URL pointing to the matching trusted QA API. Desktop chat → … → Statistics.
- Both players must share membership with the owner and both must allow history.
  Live observation only for ordinary matchmaking, with positions sampled on request
  and at least 30 seconds behind. No live engine or room handle. Buffers cleared
  after inactivity. Do not treat delay as comprehensive anti-cheat protection.
- Counts refer to authenticated socket IDs deduplicated by account, active rooms and
  participants on this instance, completed matches by Berlin calendar day across QA.
  The list filters the newest 100 eligible records within 30 days before opt-outs.
  Per-player figures refer to the displayed sample. Bookmarks are temporary in memory
  until leaving chat or reload. Completion links via source_room_id within one server
  lifetime, with the existing schachspur_game RPC checking playback again.
- Verify with a second session: ordinary and anonymous accounts denied, hidden players
  removed on refresh, membership revocation, expired tokens, slow queries, DST, reconnect,
  live to finished transition, both chats, six languages, flag-off routes and mobile.
  Run node --test server/sitePulse.test.js and full repository CI before acceptance.
- Before any wider rollout, review legal basis, notice, retention, rights and consent,
  opt-in requirements for spectators, logging and infrastructure access. No visit,
  IP, geography or device analytics here. Disable both switches to roll back.
