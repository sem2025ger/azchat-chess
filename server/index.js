require('dotenv').config();
const monitoring = require('./monitoring').initializeMonitoring();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const crypto = require('crypto');
const cors = require('cors');
const { createNrwNewsHandler, createGermanyNewsHandler } = require('./clubsNrwNews');
const { createClient } = require('@supabase/supabase-js');
const { createSocketAuthMiddleware } = require('./socketAuth');
const { timeoutOutcome } = require('./timeoutResult');
const { createMatchPersistenceFromEnv, persistRoomCompletedMatch } = require('./matchPersistence');
const { createSocketRateLimiter } = require('./rateLimiter');
const { createDurableStoreFromEnv } = require('./durableStore');
const { CANCELLED, cancelledWithoutMoves, createDurableGames, clockMilliseconds } = require('./durableGames');
const { registerClubChallenges } = require('./clubChallenges');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const clubClient = SUPABASE_URL && SUPABASE_SERVICE_KEY ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  if (process.env.NODE_ENV !== 'test') {
    console.error(
      '[boot] Missing required env: SUPABASE_URL and/or SUPABASE_ANON_KEY. Refusing to start.'
    );
    process.exit(1);
  }
}

const supabaseAuthClient = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null;

async function verifySupabaseToken(accessToken) {
  if (!supabaseAuthClient) return null;
  try {
    const { data, error } = await supabaseAuthClient.auth.getUser(accessToken);
    if (error || !data || !data.user || !data.user.id) {
      return null;
    }
    return { id: data.user.id, email: data.user.email, is_anonymous: data.user.is_anonymous };
  } catch {
    return null;
  }
}

let matchPersistence = null;
if (SUPABASE_URL && SUPABASE_SERVICE_KEY) {
  try {
    matchPersistence = createMatchPersistenceFromEnv();
    console.log('[boot] Match persistence adapter initialized.');
  } catch (err) {
    console.warn('[boot] Failed to initialize match persistence adapter:', err.message);
  }
} else {
  console.warn('[boot] SUPABASE_SERVICE_KEY not set; match persistence disabled.');
}

function setMatchPersistenceAdapter(adapter) {
  matchPersistence = adapter;
}

let tokenVerifier = verifySupabaseToken;

function setTokenVerifier(verifier) {
  tokenVerifier = verifier;
}

async function verifyTokenProxy(token) {
  const user = await tokenVerifier(token);
  if (!user?.id) return user;
  if (closedAccounts.has(user.id)) return null;
  // Until the list of open deletions is loaded, the database answers for each account.
  if (accountDeletion && !accountDeletion.restored() && await accountDeletion.isClosed(user.id)) return null;
  return user;
}

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 4000;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://chessaz.de',
  'https://www.chessaz.de',
  'https://chessaz-preview.vercel.app',
  'https://chessaz-preview-workspace.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  FRONTEND_URL,
]);

// Confirmed deployment/branch aliases for azchat-chess in the owner's Vercel team.
const VERCEL_PREVIEW_PATTERN = /^https:\/\/azchat-chess-[a-z0-9-]+-semov20207-3068s-projects\.vercel\.app$/i;
const WORKSPACE_PREVIEW_PATTERN = /^https:\/\/chessaz-preview-workspace-[a-z0-9-]+-semov20207-3068s-projects\.vercel\.app$/i;

const isOriginAllowed = (origin) => {
  if (!origin) return true;
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return true;
  if (VERCEL_PREVIEW_PATTERN.test(origin)) return true;
  if (WORKSPACE_PREVIEW_PATTERN.test(origin)) return true;
  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    callback(null, isOriginAllowed(origin));
  },
  methods: ["GET", "POST"],
};

app.use(cors(corsOptions));
if (process.env.SCHACH_TREFF_CLUB_BOARD === "true" && clubClient) {
  require("./clubBoard").install(app, clubClient, verifyTokenProxy);
}
if (process.env.SCHACH_TREFF_VOICE_REVIEW === "true" && clubClient) {
  require("./voiceReview").registerVoiceReview(app, clubClient, verifyTokenProxy, token =>
    createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { accessToken: async () => token }));
}
if (process.env.CLUBS_NRW_ENABLED === 'true') app.get('/api/clubs-nrw/news', createNrwNewsHandler({ enabled: process.env.NRW_NEWS_FEEDS_ENABLED === 'true' }));
if (process.env.CLUBS_NRW_ENABLED === 'true' && process.env.NRW_GERMANY_FEEDS_ENABLED === 'true') {
 app.get('/api/clubs-nrw/germany-news', createGermanyNewsHandler());
}
// Spieler reads/requests share the existing HTTP origin policy; no game wiring.
require('./spieler').installSpielerFromEnv(app,verifyTokenProxy);
require('./spieltag').installSpieltagFromEnv(app,verifyTokenProxy);
const tournamentOnlineEnabled = process.env.TEAM_TOURNAMENTS_ONLINE_PLAY === 'true';
const publishDueTournaments = require('./teamTournaments').installTeamTournamentsFromEnv(app, verifyTokenProxy,
  process.env, createClient, tournamentOnlineEnabled ? () => tournamentOnline.status() : undefined);
require('./aiOrganizer').installAiOrganizerFromEnv(app,verifyTokenProxy);
const advanceIndividualTournaments = process.env.INDIVIDUAL_TOURNAMENTS_LIVE_ENABLED === 'true'
  ? require('./individualTournaments').installIndividualTournaments(app, {
    client: clubClient, verifyToken: verifyTokenProxy,
    logError: code => console.warn('[individual-tournaments]', code),
  }) : null;
// Accounts being deleted or already deleted: no request, connection, action or game.
const closedAccounts = new Set();
// Players of a game that is being stored. Kept by account, because a socket can vanish meanwhile.
const startingAccounts = new Set();
const accountGate = {
  // Both storage modes: a room is in activeRooms with or without durable games.
  hold(userId) {
    const sockets = [...io.sockets.sockets.values()].filter(socket => socket.data.userId === userId);
    if (startingAccounts.has(userId) || pendingBullet.has(userId) || waitingQueue.some(socket => socket.data.userId === userId) ||
        sockets.some(socket => socket.data.startingGame) ||
        [...activeRooms.values()].some(room => room.status !== 'ended' && Object.values(room.userIds ?? {}).includes(userId))) return false;
    closedAccounts.add(userId);
    return true;
  },
  release(userId) { closedAccounts.delete(userId); },
  close(userId) {
    closedAccounts.add(userId);
    for (const [roomId, target] of inviteTargets) if (target === userId) {
      inviteTargets.delete(roomId);
      const room = activeRooms.get(roomId);
      if (room?.status === 'pending') io.to(room.players.w || room.players.b).emit('invitation_declined', { roomId });
    }
    for (const socket of io.sockets.sockets.values()) if (socket.data.userId === userId) socket.disconnect(true);
  },
};
const accountDeletion = process.env.ACCOUNT_DELETION_ENABLED === 'true' && clubClient
  ? require('./accountDeletion').installAccountDeletion(app, { client: clubClient, verifyToken: token => tokenVerifier(token), gate: accountGate,
    cleanVoice: () => require('./voiceReview').clean(clubClient),
    logError: code => console.warn('[account-deletion]', code) }) : null;
require('./vorbereitung').installVorbereitungFromEnv(app,verifyTokenProxy);
const coachIndex=require('./positions').installPositionsFromEnv(app,verifyTokenProxy);
require('./aiCoach').installAiCoachFromEnv(app,verifyTokenProxy,coachIndex);

app.get('/health', (req, res) => {
  const ok = durableGames.ready();
  res.status(ok ? 200 : 503).json({ ok, service: "aztr-chess-server", commit: process.env.RENDER_GIT_COMMIT || null });
});

const io = new Server(server, {
  cors: corsOptions,
  // CORS headers alone do not reject WebSocket handshakes.
  allowRequest: (req, callback) => callback(null, isOriginAllowed(req.headers.origin)),
});
io.use(createSocketAuthMiddleware(verifyTokenProxy));
io.use((socket, next) => {
  if (closedAccounts.has(socket.data.userId)) return next(new Error('unauthorized'));
  socket.use((_event, handle) => { if (!closedAccounts.has(socket.data.userId)) handle(); });
  next();
});

// State
let waitingQueue = []; // Array of socket objects
// Only authenticated players on the Play screen opt in to presence.
// No email addresses, access tokens or socket IDs are shared in the list.
const lobbyPresence = new Map(); // socket.id -> authenticated userId
const readyLobbySockets = new Set(); // explicit ready-to-play state
const inviteTargets = new Map(); // pending roomId -> target userId
const ALLOWED_TIME_CONTROLS = new Set(['1+0', '1+1', '2+1', '3+0', '3+2', '5+0', '10+0', '15+10', '30+0']);

function getAvailableLobbySockets() {
  return [...lobbyPresence.entries()].flatMap(([id, userId]) => {
    const peer = io.sockets.sockets.get(id);
    return peer?.connected && !closedAccounts.has(userId) && readyLobbySockets.has(id) && !socketToRoom.has(id) &&
      !waitingQueue.some(s => s.id === id) && !peer.data?.startingGame
      ? [{ peer, userId }] : [];
  });
}

function broadcastLobbyPresence() {
  // Do not disclose the full online presence roster; only players explicitly
  // ready for personal challenges are visible to other lobby participants.
  const readyUsers = [...new Set(getAvailableLobbySockets().map(({ userId }) => userId))];
  for (const [id] of lobbyPresence) {
    const peer = io.sockets.sockets.get(id);
    if (peer?.connected) {
      const visible = readyUsers.filter(uid => uid !== peer.data.userId);
      peer.emit('lobby_presence', { userIds: visible, readyUserIds: visible });
    }
  }
}

function setLobbyReady(socket, ready) {
  const id = socket.id;
  const eligible = ready && lobbyPresence.has(id) &&
    !socketToRoom.has(id) && !waitingQueue.some(s => s.id === id) &&
    !socket.data?.startingGame;
  if (eligible) readyLobbySockets.add(id);
  else readyLobbySockets.delete(id);
  socket.emit('lobby_ready_state', { ready: readyLobbySockets.has(id) });
  broadcastLobbyPresence();
}

function unregisterLobbySocket(id) {
  readyLobbySockets.delete(id);
  if (lobbyPresence.delete(id)) broadcastLobbyPresence();
}

// A replacement socket may arrive while the original pair is being persisted.
const pendingBullet = new Map();
async function confirmBullet(player) {
  if (!player.data.searchId) return player.connected; // older clients
  try {
    return await player.timeout(5000).emitWithAck('queue_ready', player.data.searchId) === true;
  } catch { return false; }
}

const activeRooms = new Map(); // roomId -> { game, players: [{ socket, color }] }
if (process.env.CHESSAZ_PULSE_QA === 'true' && clubClient && process.env.PULSE_OWNER_ID) {
  const pulse = require('./sitePulse').createPulse({
    db: clubClient, rooms: activeRooms, sockets: io.sockets.sockets, verify: verifySupabaseToken,
    owner: process.env.PULSE_OWNER_ID, participants: process.env.PULSE_QA_PLAYERS || '',
  });
  app.get(['/api/pulse', '/api/pulse/access'], pulse);
  io.on('connection', pulse.observe);
}
const socketToRoom = new Map(); // socket.id -> roomId
const durableEnabled = process.env.DURABLE_ACTIVE_GAMES === 'true';
const durableGames = createDurableGames({
  store: createDurableStoreFromEnv(), enabled: durableEnabled,
  rooms: activeRooms, socketToRoom, io,
  getMatchPersistence: () => matchPersistence, naturalGameOver: getNaturalGameOverPayload,
});
// Recover existing games even with new durable starts disabled, but optional
// recovery must not hold volatile HTTP/socket startup behind a database timeout.
const initialRecovery = durableGames.recover();
const recoveryReady = durableEnabled ? initialRecovery : Promise.resolve();
const tournamentOnline = tournamentOnlineEnabled
  ? require('./teamTournamentOnline').createTeamTournamentOnline({
    io, client: clubClient, durableEnabled, durableGames, reservePlayers: reserveTournamentPlayers,
    startRoom: startTournamentRoom, announceRoom: announceTournamentRoom, hasRoom: id => activeRooms.has(id),
    publishDue: publishDueTournaments,
  })
  : null;

function getPlayerColor(room, socketId) {
  if (!room || !room.players) return null;
  if (room.players.w === socketId) return 'w';
  if (room.players.b === socketId) return 'b';
  return null;
}

function oppositeColor(color) {
  return color === 'w' ? 'b' : color === 'b' ? 'w' : null;
}

function cleanupRoom(roomId, room) {
  if (!room) return;
  if (room.durable && !room.durableRow.result_saved) return;

  if (room.disconnects) {
    if (room.disconnects.w?.timer) {
      clearTimeout(room.disconnects.w.timer);
      room.disconnects.w.timer = null;
    }
    if (room.disconnects.b?.timer) {
      clearTimeout(room.disconnects.b.timer);
      room.disconnects.b.timer = null;
    }
  }

  // Clear every socket ID associated with this room from socketToRoom
  if (room.socketIds) {
    for (const socketId of room.socketIds) {
      socketToRoom.delete(socketId);
      const memberSocket = io.sockets.sockets.get(socketId);
      if (memberSocket) {
        memberSocket.leave(roomId);
      }
    }
  } else if (room.players) {
    for (const socketId of Object.values(room.players)) {
      if (!socketId) continue;
      socketToRoom.delete(socketId);
      const memberSocket = io.sockets.sockets.get(socketId);
      if (memberSocket) {
        memberSocket.leave(roomId);
      }
    }
  }

  activeRooms.delete(roomId);
  inviteTargets.delete(roomId);
  broadcastLobbyPresence();
}

// A finished room is kept for 30 seconds so its players can look at the result.
// It must not hold a player who already asks for the next game.
function releaseFinishedRoom(socket) {
  const roomId = socketToRoom.get(socket.id);
  const room = activeRooms.get(roomId);
  if (!roomId || (room && room.status !== 'ended')) return;
  socketToRoom.delete(socket.id);
  room?.socketIds?.delete(socket.id); // the later cleanup must not touch this player's next game
  socket.leave(roomId);
}

function finalizeGame(roomId, payload) {
  const room = activeRooms.get(roomId);
  if (room?.durable) return durableGames.finalize(roomId, payload);
  if (!room || room.status === 'ended') {
    return false;
  }

  if (['timeout', 'opponent_disconnected'].includes(payload.reason) && cancelledWithoutMoves(room)) payload = CANCELLED;
  if (payload === CANCELLED) room.status = 'ended'; // before the clocks are read: nobody has used any time
  const finalClock = clockMilliseconds(room);
  room.status = 'ended';

  if (room.disconnects) {
    if (room.disconnects.w?.timer) {
      clearTimeout(room.disconnects.w.timer);
      room.disconnects.w.timer = null;
    }
    if (room.disconnects.b?.timer) {
      clearTimeout(room.disconnects.b.timer);
      room.disconnects.b.timer = null;
    }
  }

  const gameOverPayload = {
    roomId,
    reason: payload.reason,
    result: payload.result,
    winnerColor: payload.winnerColor ?? null,
    endedBy: payload.endedBy ?? null,
    ...finalClock,
  };

  io.to(roomId).emit('game_over', gameOverPayload);

  // Authoritative match persistence (idempotent, safe)
  if (matchPersistence && !room.persisted && payload !== CANCELLED) {
    const whiteId = room.userIds?.w;
    const blackId = room.userIds?.b;

    if (!whiteId || !blackId) {
      console.warn(`[persistence] Skipping persistence for room ${roomId}: missing player user ID`);
    } else if (whiteId === blackId) {
      // Explicit handling for self-match
      console.warn(`[persistence] Skipping persistence for room ${roomId}: self-match detected (${whiteId})`);
    } else {
      let winnerId = null;
      if (payload.winnerColor === 'w') winnerId = whiteId;
      else if (payload.winnerColor === 'b') winnerId = blackId;

      const completedRecord = {
        id: crypto.randomUUID(),
        sourceRoomId: roomId,
        whiteId,
        blackId,
        winnerId,
        winnerColor: payload.winnerColor ?? null,
        result: payload.result,
        terminationReason: payload.reason,
        timeControl: room.timeControl || '10+0',
        initialTime: room.initialTime || 600,
        increment: room.increment || 0,
        initialFen: room.initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        finalFen: room.game.fen(),
        pgn: room.game.pgn() || '',
        createdAt: room.startedAt || new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      // Keep the same record/ID across retries and leave the socket event loop free.
      persistRoomCompletedMatch(room, completedRecord, matchPersistence);
    }
  }

  // Defer cleanup by 30 seconds so connected clients receive events and can view the board
  const cleanupTimer = setTimeout(() => {
    cleanupRoom(roomId, room);
  }, 30000);
  if (cleanupTimer.unref) {
    cleanupTimer.unref();
  }

  return true;
}

function markPlayerDisconnected(roomId, disconnectedColor, graceSeconds = 30) {
  const roomData = activeRooms.get(roomId);
  if (!roomData || roomData.status !== 'active') return null;
  if (roomData.durable) return durableGames.disconnect(roomId, disconnectedColor, roomData.players[disconnectedColor]);

  if (!roomData.disconnects) {
    roomData.disconnects = {
      w: { timer: null, disconnectedAt: null },
      b: { timer: null, disconnectedAt: null },
    };
  }

  const playerDisconnect = roomData.disconnects[disconnectedColor];
  if (!playerDisconnect) return null;

  playerDisconnect.disconnectedAt = Date.now();

  io.to(roomId).emit('player_disconnected', {
    roomId,
    color: disconnectedColor,
    graceSeconds,
  });

  if (playerDisconnect.timer) {
    clearTimeout(playerDisconnect.timer);
    playerDisconnect.timer = null;
  }

  playerDisconnect.timer = setTimeout(() => {
    const currentRoom = activeRooms.get(roomId);
    if (
      currentRoom &&
      currentRoom.status === 'active' &&
      currentRoom.disconnects?.[disconnectedColor]?.disconnectedAt !== null
    ) {
      const winnerColor = oppositeColor(disconnectedColor);
      finalizeGame(roomId, {
        reason: 'opponent_disconnected',
        result: winnerColor === 'w' ? '1-0' : '0-1',
        winnerColor,
        endedBy: disconnectedColor,
      });
    }
  }, graceSeconds * 1000);

  if (playerDisconnect.timer.unref) {
    playerDisconnect.timer.unref();
  }

  return playerDisconnect;
}

function reconnectPlayerToRoom(roomId, playerColor, newSocket) {
  const room = activeRooms.get(roomId);
  if (room?.durable) return durableGames.reconnect(newSocket, roomId);
  if (!room || room.status !== 'active') return null;

  const newSocketId = typeof newSocket === 'string' ? newSocket : newSocket?.id;

  if (newSocketId) {
    const oldSocketId = room.players[playerColor];
    if (oldSocketId && oldSocketId !== newSocketId) {
      socketToRoom.delete(oldSocketId);
      if (room.socketIds) room.socketIds.delete(oldSocketId);
    }
    room.players[playerColor] = newSocketId;
    if (!room.socketIds) room.socketIds = new Set();
    room.socketIds.add(newSocketId);
    socketToRoom.set(newSocketId, roomId);

    if (newSocket && typeof newSocket.join === 'function') {
      newSocket.join(roomId);
    }
  }

  // Cancel disconnect grace period for this color only
  const playerDisconnect = room.disconnects?.[playerColor];
  if (playerDisconnect && playerDisconnect.disconnectedAt !== null) {
    if (playerDisconnect.timer) {
      clearTimeout(playerDisconnect.timer);
      playerDisconnect.timer = null;
    }
    playerDisconnect.disconnectedAt = null;
    io.to(roomId).emit('player_reconnected', { roomId, color: playerColor });
  }

  const clockSampleAt = Date.now();
  let whiteTime = Math.ceil(room.whiteTimeMs / 1000);
  let blackTime = Math.ceil(room.blackTimeMs / 1000);
  if (room.lastMoveTimestamp) {
    const elapsed = Math.max(0, Math.floor((clockSampleAt - room.lastMoveTimestamp) / 1000));
    if (room.game.turn() === 'w') whiteTime = Math.max(0, whiteTime - elapsed);
    else blackTime = Math.max(0, blackTime - elapsed);
  }

  const payload = {
    roomId,
    color: playerColor,
    playerIds: { ...room.userIds },
    fen: room.game.fen(),
    history: room.game.history(),
    whiteTime,
    blackTime,
    ...clockMilliseconds(room, clockSampleAt),
    turn: room.game.turn(),
    drawOfferBy: room.drawOfferBy,
  };

  if (newSocket && typeof newSocket.emit === 'function') {
    newSocket.emit('reconnect_success', payload);
  }

  return payload;
}

// Watchdog timer: checks for clock timeouts on active games every 1 second
function checkRoomTimeouts() {
  void durableGames.tick().catch(() => console.error(JSON.stringify({ code: 'DURABLE_TICK_FAILED' })));
  if (tournamentOnline) void tournamentOnline.tick()
    .catch(() => console.error(JSON.stringify({ code: 'TOURNAMENT_ONLINE_TICK_FAILED' })));
  const now = Date.now();
  for (const [roomId, room] of activeRooms.entries()) {
    if (room.durable) {
      if (room.durableRow.result_saved && now - Date.parse(room.completedAt) >= 30000) cleanupRoom(roomId, room);
      continue;
    }
    if (room.status !== 'active' || !room.lastMoveTimestamp) continue;
    if (cancelledWithoutMoves(room)) {
      if (now >= room.lastMoveTimestamp) finalizeGame(roomId, CANCELLED);
      continue;
    }

    const currentTurn = room.game.turn();
    const elapsedMs = Math.max(0, now - room.lastMoveTimestamp);
    const remainingMs = (currentTurn === 'w' ? room.whiteTimeMs : room.blackTimeMs) - elapsedMs;

    if (remainingMs <= 0) {
      if (currentTurn === 'w') room.whiteTimeMs = 0;
      else room.blackTimeMs = 0;

      finalizeGame(roomId, timeoutOutcome(room.game, currentTurn));
    }
  }
}

const timeoutWatchdog = setInterval(checkRoomTimeouts, 1000);
if (timeoutWatchdog.unref) {
  timeoutWatchdog.unref();
}

function getNaturalGameOverPayload(game) {
  if (game.isCheckmate()) {
    const loserColor = game.turn();
    const winnerColor = oppositeColor(loserColor);
    return {
      reason: 'checkmate',
      result: winnerColor === 'w' ? '1-0' : '0-1',
      winnerColor,
      endedBy: null,
    };
  }

  if (game.isStalemate()) {
    return {
      reason: 'stalemate',
      result: '1/2-1/2',
      winnerColor: null,
      endedBy: null,
    };
  }

  if (game.isDraw()) {
    return {
      reason: 'draw',
      result: '1/2-1/2',
      winnerColor: null,
      endedBy: null,
    };
  }

  return null;
}

function rejectGameAction(socket, action, reason) {
  socket.emit('game_action_rejected', { action, reason });
}

function getActivePlayerActionContext(socket, roomId, action) {
  if (typeof roomId !== 'string' || roomId.trim().length === 0) {
    rejectGameAction(socket, action, 'invalid_payload');
    return null;
  }

  const room = activeRooms.get(roomId);
  if (!room) {
    rejectGameAction(socket, action, 'room_not_found');
    return null;
  }

  if (room.status === 'ended') {
    rejectGameAction(socket, action, 'already_ended');
    return null;
  }

  const playerColor = getPlayerColor(room, socket.id);
  if (socketToRoom.get(socket.id) !== roomId || !playerColor) {
    rejectGameAction(socket, action, 'not_in_room');
    return null;
  }

  if (room.status !== 'active') {
    rejectGameAction(socket, action, 'not_active');
    return null;
  }

  return { room, playerColor };
}

function makePrivateRoom(socket, selectedTime, roomId, color) {
  const [minutes, increment] = selectedTime.split('+').map(Number);
  const initialTime = minutes * 60;
  return {
    roomId,
    game: new Chess(),
    isPrivate: true,
    status: 'pending',
    drawOfferBy: null,
    startedAt: null,
    timeControl: selectedTime,
    initialTime,
    increment,
    initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    whiteTimeMs: initialTime * 1000,
    blackTimeMs: initialTime * 1000,
    lastMoveTimestamp: null,
    persisted: false,
    socketIds: new Set([socket.id]),
    disconnects: {
      w: { timer: null, disconnectedAt: null },
      b: { timer: null, disconnectedAt: null },
    },
    userIds: {
      w: color === 'w' ? socket.data.userId : null,
      b: color === 'w' ? null : socket.data.userId,
    },
    players: {
      w: color === 'w' ? socket.id : null,
      b: color === 'w' ? null : socket.id,
    },
  };
}

function createPrivateRoom(socket, payload) {
    if (!socket.data?.limiter?.allow('lobby')) {
      socket.emit('rate_limit_exceeded', { action: 'create_private_room' });
      return;
    }
    if (!durableGames.ready()) { socket.emit('join_failed', { reason: 'storage_unavailable' }); return; }
    if (socket.data.startingGame) return;

    const existingRoomId = socketToRoom.get(socket.id);
    if (existingRoomId) {
      const existingRoom = activeRooms.get(existingRoomId);
      if (existingRoom) {
        if (existingRoom.isPrivate === true && existingRoom.status === 'pending' && (existingRoom.players.w === socket.id || existingRoom.players.b === socket.id)) {
          socket.emit('private_room_created', { roomId: existingRoomId, timeControl: existingRoom.timeControl });
          return;
        } else {
          socket.emit('join_failed', { reason: "already_in_room" });
          return;
        }
      } else {
        socketToRoom.delete(socket.id);
      }
    }

    // Only the new mobile invitation sends a time control. Legacy callers retain 10+0.
    const requestedTime = payload?.timeControl;
    if (requestedTime !== undefined && !ALLOWED_TIME_CONTROLS.has(requestedTime)) {
      socket.emit('join_failed', { reason: 'invalid_time_control' });
      return;
    }
    const selectedTime = requestedTime ?? '10+0';
    const roomId = crypto.randomUUID();
    const color = Math.random() > 0.5 ? 'w' : 'b';
    const roomData = makePrivateRoom(socket, selectedTime, roomId, color);

    activeRooms.set(roomId, roomData);
    socketToRoom.set(socket.id, roomId);
    setLobbyReady(socket, false);
    socket.join(roomId);

    console.log(`Private match created: ${roomId} by ${socket.id}`);
    socket.emit('private_room_created', { roomId, timeControl: selectedTime });
  }

// Owner, 27.12.2026: the clocks start with the first move. White has this long for it; after that the game is
// cancelled without a result. On a tournament board White's own time runs instead.
const FIRST_MOVE_GRACE_MS = 30000;
function firstClockStart() {
  return Date.now() + (process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED === 'true' ? FIRST_MOVE_GRACE_MS : 0);
}

function seatPrivateOpponent(roomData, socket, color) {
  roomData.players[color] = socket.id;
  if (!roomData.socketIds) roomData.socketIds = new Set();
  roomData.socketIds.add(socket.id);
  roomData.userIds[color] = socket.data.userId;
  roomData.startedAt = new Date().toISOString();
  roomData.status = 'active';
  roomData.drawOfferBy = null;
  roomData.whiteTimeMs = roomData.initialTime * 1000;
  roomData.blackTimeMs = roomData.initialTime * 1000;
  roomData.lastMoveTimestamp = firstClockStart();
}

async function joinPrivateRoom(socket, payload, limiterChecked = false) {
    try {
      if (!limiterChecked && !socket.data?.limiter?.allow('lobby')) {
        socket.emit('rate_limit_exceeded', { action: 'join_private_room' });
        return;
      }

      if (!payload || typeof payload !== 'object' || !payload.roomId || typeof payload.roomId !== 'string') {
        socket.emit('join_failed', { reason: "room_not_found" });
        return;
      }

      const roomId = payload.roomId;
      // Explicit invitations cannot be redeemed by another signed-in user.
      const inviteTarget = inviteTargets.get(roomId);
      if (inviteTarget && inviteTarget !== socket.data.userId) {
        socket.emit('join_failed', { reason: 'invitation_not_for_you' }); return;
      }
      const roomData = activeRooms.get(roomId);
      if (!durableGames.ready()) { socket.emit('join_failed', { reason: 'storage_unavailable' }); return; }
      if (socket.data.startingGame || socketToRoom.has(socket.id)) {
        socket.emit('join_failed', { reason: 'already_in_room' }); return;
      }

      if (!roomData || !roomData.isPrivate) {
        socket.emit('join_failed', { reason: "room_not_found" });
        return;
      }

      if (roomData.status !== 'pending' || (roomData.players.w && roomData.players.b)) {
        socket.emit('join_failed', { reason: "room_full" });
        return;
      }

      if (roomData.players.w === socket.id || roomData.players.b === socket.id) {
        socket.emit('join_failed', { reason: "already_in_room" });
        return;
      }

      // Prevent same user from playing against themselves in private room
      const creatorColor = roomData.players.w ? 'w' : 'b';
      if (roomData.userIds[creatorColor] && roomData.userIds[creatorColor] === socket.data?.userId) {
        socket.emit('join_failed', { reason: "already_in_room" });
        return;
      }

      const emptyColor = roomData.players.w === null ? 'w' : 'b';
      const creatorSocketId = roomData.players[creatorColor];

      seatPrivateOpponent(roomData, socket, emptyColor);

      // Reserve both identities while creation is in flight. No start is announced
      // until the single database transition has been acknowledged.
      roomData.status = 'starting';
      socket.data.startingGame = true;
      try {
        const startedRoom = { ...roomData, status: 'active' };
        await durableGames.start(startedRoom);
        Object.assign(roomData, startedRoom);
      } catch (error) {
        const reason = error?.code === 'ACDEL' ? 'player_unavailable' : 'storage_unavailable';
        cleanupRoom(roomId, roomData);
        io.to(creatorSocketId).emit('join_failed', { reason });
        socket.emit('join_failed', { reason }); return;
      } finally { socket.data.startingGame = false; }
      roomData.status = 'active';

      inviteTargets.delete(roomId);
      socketToRoom.set(socket.id, roomId);
      socket.join(roomId);
      setLobbyReady(socket, false);

      console.log(`Private match joined: ${roomId} [${creatorSocketId}=${creatorColor}, ${socket.id}=${emptyColor}]`);

      io.to(creatorSocketId).emit('match_found', { roomId, color: creatorColor });
      socket.emit('match_found', { roomId, color: emptyColor });

      io.to(roomId).emit('game_start', {
        whiteTime: roomData.initialTime,
        blackTime: roomData.initialTime,
        ...clockMilliseconds(roomData),
      });
      if (roomData.durable) {
        for (const color of ['w', 'b']) if (!io.sockets.sockets.get(roomData.players[color])?.connected) {
          void durableGames.disconnect(roomId, color, roomData.players[color]);
        }
      }
    } catch (e) {
      console.error("Error joining private room:", e);
      socket.emit('join_failed', { reason: "room_not_found" });
    }
  }

async function startClubChallengeGame(creator, opponent, timeControl) {
      if ([creator, opponent].some(peer => closedAccounts.has(peer.data.userId)) || !creator.connected || !opponent.connected || socketToRoom.has(creator.id) || socketToRoom.has(opponent.id) ||
          waitingQueue.some(peer => [creator.data.userId,opponent.data.userId].includes(peer.data?.userId))) {
        throw Object.assign(new Error('player_unavailable'),{reason:'player_unavailable'});
      }
      createPrivateRoom(creator,{timeControl});
      const roomId = socketToRoom.get(creator.id);
      if (!roomId || activeRooms.get(roomId)?.status !== 'pending') throw Object.assign(new Error('storage_unavailable'),{reason:'storage_unavailable'});
      activeRooms.get(roomId).isPrivate = 'challenge';
      inviteTargets.set(roomId,opponent.data.userId);
      await joinPrivateRoom(opponent,{roomId},true);
      if (activeRooms.get(roomId)?.status !== 'active') {
        const pending = activeRooms.get(roomId);
        if (pending?.status === 'pending') cleanupRoom(roomId,pending);
        throw Object.assign(new Error('storage_unavailable'),{reason:'storage_unavailable'});
      }
      return roomId;
}

function reserveTournamentPlayers(whiteId, blackId, reservedRoomId) {
  const players = [whiteId, blackId];
  if (players.some(id => closedAccounts.has(id) || startingAccounts.has(id))) return null;
  if ([...activeRooms.values()].some(room => room.roomId !== reservedRoomId && room.status !== 'ended'
    && players.some(id => [room.userIds?.w, room.userIds?.b].includes(id)))) return null;
  const sockets = [...io.sockets.sockets.values()].filter(socket => socket.connected && players.includes(socket.data.userId));
  if (sockets.some(socket => socket.data.startingGame ||
      (socketToRoom.has(socket.id) && socketToRoom.get(socket.id) !== reservedRoomId)) ||
      waitingQueue.some(socket => players.includes(socket.data.userId))) return null;
  const [white, black] = players.map(id => sockets.find(socket => socket.data.userId === id));
  if (!white || !black) return null;
  for (const socket of sockets) socket.data.startingGame = true;
  for (const id of players) startingAccounts.add(id);
  return { white, black, release() {
    for (const socket of sockets) socket.data.startingGame = false;
    for (const id of players) startingAccounts.delete(id);
  } };
}

async function startTournamentRoom(board, { white, black }) {
  const roomId = board.room_id;
  if (activeRooms.get(roomId)?.durable) return;
  if (!white.connected || !black.connected || !durableEnabled || !durableGames.ready()) throw new Error('player_unavailable');
  const room = makePrivateRoom(white, board.time_control, roomId, 'w');
  seatPrivateOpponent(room, black, 'b');
  room.isPrivate = 'tournament'; // Kept in the stored state: this board needs a result even without moves.
  await durableGames.start(room);
  if (!room.durable) throw new Error('storage_unavailable');
  for (const player of [white, black]) {
    socketToRoom.set(player.id, roomId);
    player.join(roomId);
    setLobbyReady(player, false);
  }
  room.tournamentStartUnannounced = true;
  activeRooms.set(roomId, room);
  for (const color of ['w', 'b']) if (!io.sockets.sockets.get(room.players[color])?.connected) {
    void durableGames.disconnect(roomId, color, room.players[color]);
  }
}

function announceTournamentRoom(roomId) {
  const room = activeRooms.get(roomId);
  if (!room?.tournamentStartUnannounced || room.status !== 'active') return;
  room.tournamentStartUnannounced = false;
  for (const color of ['w', 'b']) {
    io.to(room.players[color]).emit('match_found', { roomId, color, tournament: true });
  }
  io.to(roomId).emit('game_start', {
    whiteTime: room.initialTime,
    blackTime: room.initialTime,
    ...clockMilliseconds(room),
  });
}

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.data = socket.data || {};
  socket.data.limiter = createSocketRateLimiter();
  if (tournamentOnline) tournamentOnline.register(socket);
  registerClubChallenges(socket, { client: clubClient, io, allowedTimeControls: ALLOWED_TIME_CONTROLS,
    startGame: startClubChallengeGame,
  });


  socket.on('lobby_presence_enter', () => {
    lobbyPresence.set(socket.id, socket.data.userId);
    // Entering Play does not opt a user in. Only a deliberate ready toggle
    // makes the authenticated player discoverable to other lobby users.
    setLobbyReady(socket, false);
  });

  socket.on('lobby_ready_set', (payload) => {
    if (typeof payload?.ready !== 'boolean' || !socket.data?.limiter?.allow('lobby')) {
      socket.emit('lobby_ready_state', { ready: readyLobbySockets.has(socket.id) });
      return;
    }
    setLobbyReady(socket, payload.ready);
  });

  socket.on('lobby_presence_leave', () => unregisterLobbySocket(socket.id));

  socket.on('invite_lobby_player', (payload) => {
    if (!socket.data.limiter.allow('lobby')) {
      socket.emit('invitation_failed', { reason: 'rate_limit_exceeded' }); return;
    }
    const targetUserId = payload?.targetUserId;
    const roomId = payload?.roomId;
    if (typeof targetUserId !== 'string' || typeof roomId !== 'string' ||
        targetUserId === socket.data.userId || !lobbyPresence.has(socket.id)) {
      socket.emit('invitation_failed', { reason: 'invalid_invitation' }); return;
    }
    const room = activeRooms.get(roomId);
    if (!room || !room.isPrivate || room.status !== 'pending' ||
        !Object.values(room.players).includes(socket.id) ||
        !ALLOWED_TIME_CONTROLS.has(room.timeControl)) {
      socket.emit('invitation_failed', { reason: 'invalid_invitation' }); return;
    }
    const recipient = getAvailableLobbySockets().find(x => x.userId === targetUserId);
    if (!recipient) {
      socket.emit('invitation_failed', { reason: 'player_unavailable' }); return;
    }
    if (inviteTargets.has(roomId)) {
      socket.emit('invitation_failed', { reason: 'already_invited' }); return;
    }
    inviteTargets.set(roomId, targetUserId);
    recipient.peer.emit('lobby_game_invitation', {
      roomId, fromUserId: socket.data.userId, timeControl: room.timeControl
    });
    socket.emit('invitation_sent', { roomId });
  });

  socket.on('decline_lobby_invitation', (payload) => {
    const roomId = payload?.roomId;
    if (typeof roomId !== 'string' || inviteTargets.get(roomId) !== socket.data.userId) return;
    const room = activeRooms.get(roomId);
    if (room?.status === 'pending') {
      const hostId = room.players.w || room.players.b;
      io.to(hostId).emit('invitation_declined', { roomId });
    }
    inviteTargets.delete(roomId);
  });

  socket.on('join_queue', async (payload) => {
    if (!socket.data.limiter.allow('lobby')) {
      socket.emit('rate_limit_exceeded', { action: 'join_queue' });
      return;
    }

    const userId = socket.data?.userId;
    const selectedTime = payload?.timeControl ?? '10+0';
    if (!ALLOWED_TIME_CONTROLS.has(selectedTime)) {
      socket.emit('join_failed', { reason: 'invalid_time_control' }); return;
    }
    if (!durableGames.ready()) { socket.emit('join_failed', { reason: 'storage_unavailable' }); return; }
    if (socket.data.startingGame) return;

    const searchId = selectedTime === '1+0' && typeof payload?.searchId === 'string' &&
      /^[a-f0-9-]{36}$/i.test(payload.searchId) ? payload.searchId : null;
    if (searchId) {
      const pending = pendingBullet.get(userId);
      if (pending) {
        socket.data.searchId = searchId;
        await pending;
      }
      if (!socket.connected || socket.data.cancelledSearch === searchId) return;
      // Replay only this authenticated player's own match. GameScreen requests
      // the normal authoritative snapshot, never a new initial clock.
      for (const room of activeRooms.values()) {
        if (room.status !== 'active' || room.timeControl !== '1+0' || room.isPrivate) continue;
        const color = room.userIds.w === userId ? 'w' : room.userIds.b === userId ? 'b' : null;
        if (!color) continue;
        if (room.searchIds?.[color] === searchId) socket.emit('match_found', {roomId: room.roomId, color});
        else socket.emit('join_failed', {reason: 'already_in_room'});
        return;
      }
      const previous = waitingQueue.find(peer => peer.data.userId === userId);
      if (previous && previous !== socket) {
        if (previous.data.searchId !== searchId) {
          socket.emit('join_failed', {reason:'already_in_room'});
          return;
        }
        waitingQueue = waitingQueue.filter(peer => peer !== previous);
      }
    }

    // Prevent duplicate entries by socket.id or authenticated userId
    if (waitingQueue.some(s => s.id === socket.id || (userId && s.data?.userId === userId))) {
      return;
    }
    releaseFinishedRoom(socket);
    if (socketToRoom.has(socket.id)) return;

    socket.data.searchId = searchId;
    socket.data.matchTimeControl = selectedTime;
    waitingQueue.push(socket);
    setLobbyReady(socket, false);

    // Pair players when at least 2 are waiting with distinct user IDs.
    let retryBullet = false;
    while (waitingQueue.length >= 2) {
      let p1Index = -1;
      let p2Index = -1;
      for (let i = 0; i < waitingQueue.length && p2Index === -1; i++) {
        const candidate = waitingQueue[i];
        if (retryBullet && candidate.data.matchTimeControl !== '1+0') continue;
        const match = waitingQueue.findIndex((s, idx) => idx > i &&
          s.data.matchTimeControl === candidate.data.matchTimeControl &&
          s.data?.userId !== candidate.data?.userId);
        if (match !== -1) { p1Index = i; p2Index = match; }
      }

      if (p2Index !== -1) {
        const player2 = waitingQueue.splice(p2Index, 1)[0];
        const player1 = waitingQueue.splice(p1Index, 1)[0];
        player1.data.startingGame = true;
        player2.data.startingGame = true;

        const pair = [player1, player2];
        for (const peer of pair) startingAccounts.add(peer.data.userId);
        const checkReady = pair.some(peer => peer.data.searchId);
        let release;
        if (checkReady) {
          const pending = new Promise(resolve => { release = resolve; });
          for (const peer of pair) pendingBullet.set(peer.data.userId, pending);
        }
        const finishPairing = () => {
          for (const peer of pair) {
            peer.data.startingGame = false;
            startingAccounts.delete(peer.data.userId);
            if (checkReady) pendingBullet.delete(peer.data.userId);
          }
          release?.();
        };
        if (checkReady) {
          const ready = await Promise.all(pair.map(confirmBullet));
          const available = pair.map((peer, i) => ready[i] && peer.connected &&
            (!peer.data.searchId || peer.data.cancelledSearch !== peer.data.searchId));
          if (!available.every(Boolean)) {
            finishPairing();
            for (const [i, peer] of pair.entries()) {
              if (!available[i]) {
                peer.emit('join_failed', {reason:'player_unavailable'});
              } else if (!waitingQueue.some(queued => queued.id === peer.id ||
                  queued.data.userId === peer.data.userId)) {
                waitingQueue.push(peer);
              }
            }
            // Let reconnects already waiting on this pair reclaim their queue entry.
            await Promise.resolve();
            retryBullet = true;
            continue;
          }
        }

        const roomId = crypto.randomUUID();
        const colors = Math.random() > 0.5 ? ['w', 'b'] : ['b', 'w'];

        player1.join(roomId);
        player2.join(roomId);

        const [minutes, increment] = player1.data.matchTimeControl.split('+').map(Number);
        const initialTime = minutes * 60;
        const roomData = {
          roomId,
          game: new Chess(),
          status: 'active',
          drawOfferBy: null,
          searchIds: { [colors[0]]: player1.data.searchId, [colors[1]]: player2.data.searchId },
          startedAt: new Date().toISOString(),
          timeControl: player1.data.matchTimeControl,
          initialTime,
          increment,
          initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          whiteTimeMs: initialTime * 1000,
          blackTimeMs: initialTime * 1000,
          lastMoveTimestamp: firstClockStart(),
          persisted: false,
          socketIds: new Set([player1.id, player2.id]),
          disconnects: {
            w: { timer: null, disconnectedAt: null },
            b: { timer: null, disconnectedAt: null },
          },
          userIds: {
            w: colors[0] === 'w' ? player1.data.userId : player2.data.userId,
            b: colors[0] === 'b' ? player1.data.userId : player2.data.userId,
          },
          players: {
            w: colors[0] === 'w' ? player1.id : player2.id,
            b: colors[0] === 'b' ? player1.id : player2.id,
          },
        };

        try {
          await durableGames.start(roomData);
        } catch (error) {
          const reason = error?.code === 'ACDEL' ? 'player_unavailable' : 'storage_unavailable';
          player1.leave(roomId); player2.leave(roomId);
          player1.emit('join_failed', { reason });
          player2.emit('join_failed', { reason });
          return;
        } finally {
          finishPairing();
        }
        activeRooms.set(roomId, roomData);
        socketToRoom.set(player1.id, roomId);
        socketToRoom.set(player2.id, roomId);
        setLobbyReady(player1, false);
        setLobbyReady(player2, false);

        console.log(`Match created: ${roomId} [${player1.id}=${colors[0]}, ${player2.id}=${colors[1]}]`);

        player1.emit('match_found', { roomId, color: colors[0] });
        player2.emit('match_found', { roomId, color: colors[1] });

        io.to(roomId).emit('game_start', {
          whiteTime: roomData.initialTime,
          blackTime: roomData.initialTime,
          ...clockMilliseconds(roomData),
        });
        if (roomData.durable) {
          for (const player of [player1, player2]) if (!player.connected) {
            void durableGames.disconnect(roomId, getPlayerColor(roomData, player.id), player.id);
          }
        }
      }
      break;
    }
  });

  socket.on('cancel_matchmaking', () => {
    socket.data.cancelledSearch = socket.data.searchId;
    waitingQueue = waitingQueue.filter((waitingSocket) => waitingSocket.id !== socket.id);
    broadcastLobbyPresence();

    const roomId = socketToRoom.get(socket.id);
    if (roomId) {
      const room = activeRooms.get(roomId);
      if (room) {
        if (room.isPrivate === true && room.status === 'pending' && (room.players.w === socket.id || room.players.b === socket.id)) {
          activeRooms.delete(roomId);
          inviteTargets.delete(roomId);
          socketToRoom.delete(socket.id);
          broadcastLobbyPresence();
          socket.leave(roomId);
        }
      } else {
        socketToRoom.delete(socket.id);
      }
    }
  });

  socket.on('create_private_room', payload => createPrivateRoom(socket, payload));

  socket.on('join_private_room', payload => void joinPrivateRoom(socket, payload));

  socket.on('resign_game', (payload) => {
    if (activeRooms.get(payload?.roomId)?.durable) { void durableGames.action(socket, 'resign_game', payload); return; }
    if (!socket.data?.limiter?.allow('game_action')) {
      socket.emit('game_action_rejected', { action: 'resign_game', reason: 'rate_limit_exceeded' });
      return;
    }

    const roomId = payload?.roomId;
    const context = getActivePlayerActionContext(socket, roomId, 'resign_game');
    if (!context) return;

    const resigningColor = context.playerColor;
    const winnerColor = oppositeColor(resigningColor);

    finalizeGame(roomId, {
      reason: 'resignation',
      result: winnerColor === 'w' ? '1-0' : '0-1',
      winnerColor,
      endedBy: resigningColor,
    });
  });

  socket.on('draw_offer', (payload) => {
    if (activeRooms.get(payload?.roomId)?.durable) { void durableGames.action(socket, 'draw_offer', payload); return; }
    if (!socket.data?.limiter?.allow('game_action')) {
      socket.emit('game_action_rejected', { action: 'draw_offer', reason: 'rate_limit_exceeded' });
      return;
    }

    const roomId = payload?.roomId;
    const context = getActivePlayerActionContext(socket, roomId, 'draw_offer');
    if (!context) return;

    const { room, playerColor } = context;
    if (room.drawOfferBy === playerColor) {
      rejectGameAction(socket, 'draw_offer', 'duplicate_draw_offer');
      return;
    }

    if (room.drawOfferBy === oppositeColor(playerColor)) {
      rejectGameAction(socket, 'draw_offer', 'existing_draw_offer');
      return;
    }

    room.drawOfferBy = playerColor;
    io.to(roomId).emit('draw_offer_received', { roomId, offeredBy: playerColor });
  });

  socket.on('draw_accept', (payload) => {
    if (activeRooms.get(payload?.roomId)?.durable) { void durableGames.action(socket, 'draw_accept', payload); return; }
    if (!socket.data?.limiter?.allow('game_action')) {
      socket.emit('game_action_rejected', { action: 'draw_accept', reason: 'rate_limit_exceeded' });
      return;
    }

    const roomId = payload?.roomId;
    const context = getActivePlayerActionContext(socket, roomId, 'draw_accept');
    if (!context) return;

    const { room, playerColor } = context;
    if (!room.drawOfferBy) {
      rejectGameAction(socket, 'draw_accept', 'no_draw_offer');
      return;
    }

    if (room.drawOfferBy === playerColor) {
      rejectGameAction(socket, 'draw_accept', 'own_draw_offer');
      return;
    }

    finalizeGame(roomId, {
      reason: 'draw_agreement',
      result: '1/2-1/2',
      winnerColor: null,
      endedBy: playerColor,
    });
  });

  socket.on('draw_decline', (payload) => {
    if (activeRooms.get(payload?.roomId)?.durable) { void durableGames.action(socket, 'draw_decline', payload); return; }
    if (!socket.data?.limiter?.allow('game_action')) {
      socket.emit('game_action_rejected', { action: 'draw_decline', reason: 'rate_limit_exceeded' });
      return;
    }

    const roomId = payload?.roomId;
    const context = getActivePlayerActionContext(socket, roomId, 'draw_decline');
    if (!context) return;

    const { room, playerColor } = context;
    if (!room.drawOfferBy) {
      rejectGameAction(socket, 'draw_decline', 'no_draw_offer');
      return;
    }

    if (room.drawOfferBy === playerColor) {
      rejectGameAction(socket, 'draw_decline', 'own_draw_offer');
      return;
    }

    room.drawOfferBy = null;
    io.to(roomId).emit('draw_offer_declined', { roomId, declinedBy: playerColor });
  });

  socket.on('make_move', (payload) => {
    if (activeRooms.get(payload?.roomId)?.durable) { void durableGames.action(socket, 'make_move', payload); return; }
    try {
      if (!socket.data?.limiter?.allow('move')) {
        socket.emit('move_rejected', { reason: "rate_limit_exceeded" });
        return;
      }

      if (!payload || typeof payload !== 'object') {
        socket.emit('move_rejected', { reason: "invalid_payload" });
        return;
      }
      const { roomId, move } = payload;
      if (!roomId || !move) {
        socket.emit('move_rejected', { reason: "invalid_payload" });
        return;
      }

      const roomData = activeRooms.get(roomId);
      if (!roomData) {
        socket.emit('move_rejected', { reason: "room_not_found" });
        return;
      }

      if (roomData.status !== 'active') {
        socket.emit('move_rejected', { reason: "game_not_active" });
        return;
      }

      if (!roomData.players.w || !roomData.players.b) {
        socket.emit('move_rejected', { reason: "game_not_started" });
        return;
      }

      const game = roomData.game;
      if (roomData.players[game.turn()] !== socket.id) {
        socket.emit('move_rejected', { reason: "not_your_turn" });
        return;
      }

      const moverColor = getPlayerColor(roomData, socket.id);

      // Compute elapsed time and remaining time WITHOUT mutating stored clock
      const now = Date.now();
      const elapsedMs = roomData.lastMoveTimestamp ? Math.max(0, now - roomData.lastMoveTimestamp) : 0;
      const activePlayerTimeMs = moverColor === 'w' ? roomData.whiteTimeMs : roomData.blackTimeMs;
      const remainingTimeMs = activePlayerTimeMs - elapsedMs;

      // Check timeout before move execution
      if (remainingTimeMs <= 0) {
        if (moverColor === 'w') roomData.whiteTimeMs = 0;
        else roomData.blackTimeMs = 0;

        finalizeGame(roomId, timeoutOutcome(game, moverColor));
        return;
      }

      // Validate and apply chess move
      let result = null;
      try {
        result = game.move(move);
      } catch {
        socket.emit('move_rejected', { reason: "illegal_move" });
        return;
      }

      if (!result) {
        socket.emit('move_rejected', { reason: "illegal_move" });
        return;
      }

      // ONLY AFTER a legal move: commit remaining time and add increment
      if (moverColor === 'w') {
        roomData.whiteTimeMs = Math.max(0, remainingTimeMs + (roomData.increment * 1000));
      } else {
        roomData.blackTimeMs = Math.max(0, remainingTimeMs + (roomData.increment * 1000));
      }
      roomData.lastMoveTimestamp = now;

      if (roomData.drawOfferBy && roomData.drawOfferBy !== moverColor) {
        roomData.drawOfferBy = null;
        io.to(roomId).emit('draw_offer_declined', { roomId, declinedBy: moverColor });
      }

      // Valid move broadcast with authoritative clocks
      io.to(roomId).emit('update_board', {
        fen: game.fen(),
        history: game.history(),
        whiteTime: Math.ceil(roomData.whiteTimeMs / 1000),
        blackTime: Math.ceil(roomData.blackTimeMs / 1000),
        ...clockMilliseconds(roomData),
      });

      const gameOverPayload = getNaturalGameOverPayload(game);
      if (gameOverPayload) {
        finalizeGame(roomId, gameOverPayload);
      }
    } catch (e) {
      console.error("Error processing move:", e);
      socket.emit('move_rejected', { reason: "invalid_payload" });
    }
  });

  socket.on('reconnect_game', (payload) => {
    const roomId = payload?.roomId;
    if (activeRooms.get(roomId)?.durable || (!activeRooms.has(roomId) && (durableEnabled || SUPABASE_SERVICE_KEY))) {
      void durableGames.reconnect(socket, roomId); return;
    }
    if (!roomId || typeof roomId !== 'string') {
      socket.emit('reconnect_failed', { reason: 'invalid_payload' });
      return;
    }

    const room = activeRooms.get(roomId);
    if (!room || room.status !== 'active') {
      socket.emit('reconnect_failed', { reason: 'game_not_active' });
      return;
    }

    const userId = socket.data?.userId;
    let playerColor = null;
    if (room.userIds?.w && room.userIds.w === userId) playerColor = 'w';
    else if (room.userIds?.b && room.userIds.b === userId) playerColor = 'b';

    if (!playerColor) {
      socket.emit('reconnect_failed', { reason: 'not_a_player' });
      return;
    }

    reconnectPlayerToRoom(roomId, playerColor, socket);
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    if (socket.data) {
      socket.data.limiter = null;
    }

    // Remove from waiting queue
    waitingQueue = waitingQueue.filter((s) => s.id !== socket.id);
    unregisterLobbySocket(socket.id);

    // Handle room disconnect
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) return;

    const roomData = activeRooms.get(roomId);
    if (!roomData) {
      socketToRoom.delete(socket.id);
      return;
    }

    if (roomData.status === 'ended') {
      socketToRoom.delete(socket.id);
      return;
    }

    if (roomData.status === 'pending') {
      cleanupRoom(roomId, roomData);
      return;
    }

    const disconnectedColor = getPlayerColor(roomData, socket.id);
    if (!disconnectedColor) {
      socketToRoom.delete(socket.id);
      return;
    }

    markPlayerDisconnected(roomId, disconnectedColor);
  });
});

// Observe HTTP errors without replacing Express's existing final handler.
app.use(monitoring.expressErrorHandler);

if (require.main === module) {
  // A slow database must not hold up the start; until then verifyTokenProxy asks it per account.
  const deletionsRestored = accountDeletion
    ? Promise.race([accountDeletion.restore(), new Promise(resolve => { setTimeout(resolve, 5000).unref(); })]) : null;
  Promise.all([recoveryReady, deletionsRestored]).then(() => server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    if (advanceIndividualTournaments) {
      void advanceIndividualTournaments();
      const timer = setInterval(advanceIndividualTournaments, 5000);
      timer.unref();
      server.once('close', () => clearInterval(timer));
    }
    if (accountDeletion) {
      void accountDeletion.resume();
      const timer = setInterval(accountDeletion.resume, 10 * 60 * 1000);
      const retry = setInterval(() => { if (accountDeletion.pendingCheck()) void accountDeletion.resume(); }, 15000);
      for (const each of [timer, retry]) { each.unref(); server.once('close', () => clearInterval(each)); }
    }
  }));
}

module.exports = {
  app,
  server,
  io,
  activeRooms,
  waitingQueue,
  socketToRoom,
  finalizeGame,
  cleanupRoom,
  setMatchPersistenceAdapter,
  setTokenVerifier,
  timeoutWatchdog,
  checkRoomTimeouts,
  markPlayerDisconnected,
  reconnectPlayerToRoom,
  getPlayerColor,
  oppositeColor,
  getNaturalGameOverPayload,
  rejectGameAction,
  getActivePlayerActionContext,
  durableGames,
  tournamentOnline,
  startClubChallengeGame,
  recoveryReady,
  lobbyPresence,
  readyLobbySockets,
  accountGate,
  reserveTournamentPlayers,
  verifyTokenProxy,
};

