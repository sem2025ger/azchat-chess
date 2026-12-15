const { Chess } = require('chess.js');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const express = require('express');
const bucket = 'schach-treff-voice';
const files = 'schach_voice_files';
const webm = 'audio/webm;codecs=opus';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function check(ok) {
  if (!ok) throw Error('invalid review');
}
function validate({ start_fen, moves, duration_ms, mime }) {
  check(
    typeof start_fen === 'string' &&
      start_fen.length <= 200 &&
      start_fen.split(' ').length === 6 &&
      / \d{1,8} [1-9]\d{0,7}$/.test(start_fen),
  );
  check(
    [webm, 'audio/mp4'].includes(mime) &&
      Number.isInteger(duration_ms) &&
      duration_ms > 0 &&
      duration_ms <= 90000,
  );
  check(Array.isArray(moves) && moves.length <= 120);
  const game = new Chess(start_fen);
  const king = game
    .board()
    .flat()
    .find((p) => p?.type === 'k' && p.color !== game.turn());
  check(king && !game.isAttacked(king.square, game.turn()));
  const [, turn, rights, ep] = start_fen.split(' ');
  for (const color of ['w', 'b']) {
    const pieces = game
      .board()
      .flat()
      .filter((p) => p?.color === color);
    const count = (type) => pieces.filter((p) => p.type === type).length;
    const promoted = ['q', 'r', 'n', 'b'].reduce(
      (sum, type) => sum + Math.max(0, count(type) - (type === 'q' ? 1 : 2)),
      0,
    );
    check(pieces.length <= 16 && count('p') + promoted <= 8);
    const rank = color === 'w' ? 1 : 8;
    for (const side of ['k', 'q']) {
      if (!rights.includes(color === 'w' ? side.toUpperCase() : side)) continue;
      const k = game.get('e' + rank),
        r = game.get((side === 'k' ? 'h' : 'a') + rank);
      check(k?.type === 'k' && k.color === color && r?.type === 'r' && r.color === color);
    }
  }
  if (ep !== '-') {
    const pawn = game.get(ep[0] + (turn === 'w' ? 5 : 4));
    check(
      !game.get(ep) && pawn?.type === 'p' && pawn.color !== turn && !game.get(ep[0] + (turn === 'w' ? 7 : 2)),
    );
  }
  let last = -1;
  const line = moves.map(({ uci, san, t_ms }) => {
    check(
      Number.isInteger(t_ms) &&
        t_ms > last &&
        t_ms <= duration_ms &&
        typeof uci === 'string' &&
        /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci),
    );
    last = t_ms;
    const move = game.move(uci);
    check(move.lan === uci && move.san === san);
    return { uci, san, t_ms };
  });
  return { start_fen, moves: line, duration_ms, mime };
}
// Decode to bounded mono PCM. Never trust container duration or publish the input container.
function convert(data, args, limit) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-threads',
        '1',
        '-protocol_whitelist',
        'pipe',
        ...args,
        'pipe:1',
      ],
      { timeout: 10000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const chunks = [];
    let size = 0;
    child.on('error', reject);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) child.kill('SIGKILL');
      else chunks.push(chunk);
    });
    child.on('close', (code) =>
      code === 0 && size > 0 && size <= limit ? resolve(Buffer.concat(chunks)) : reject(Error('audio')),
    );
    child.stdin.on('error', () => {});
    child.stdin.end(data);
  });
}
const modelPath = resolve(__dirname, 'assets/rnnoise/sh.rnnn');
let filterConfig;
function detectSpeechFilters() {
  const listing = spawnSync('ffmpeg', ['-filters'], { encoding: 'utf8', timeout: 5000 });
  const has = (name) => listing.status === 0 && listing.stdout.split('\n').some(
    (line) => line.trim().split(/\s+/)[1] === name,
  );
  return {
    neural: has('arnndn'),
    deesser: has('deesser'),
    version: listing.stderr?.match(/^ffmpeg version (\S+)/m)?.[1] ?? 'unknown',
  };
}
function filterPath(path) {
  // First escape option delimiters, then protect the escaped value in the filtergraph.
  const option = path.replace(/[\\:']/g, (c) => '\\' + c);
  return "'" + option.replace(/'/g, "'\\''") + "'";
}
function voiceFilter(pcm, config) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
  const peakDb = 20 * Math.log10(peak / 32768);
  const gain = peak && peakDb <= -24 ? Math.min(26, -9 - peakDb) : 0;
  const samples = pcm.length / 2;
  return [
    `volume=${gain.toFixed(3)}dB`,
    'aresample=48000',
    ...(config.neural
      ? [`arnndn=m=${filterPath(modelPath)}:mix=0.97`, 'afftdn=nr=6:nf=-45:tn=1']
      : ['afftdn=nr=14:nf=-45:tn=1']),
    'highpass=f=100',
    'equalizer=f=190:t=q:w=0.9:g=0.65',
    'equalizer=f=250:t=q:w=1.0:g=-2.5',
    'equalizer=f=3200:t=q:w=1.2:g=4.5',
    'equalizer=f=8000:t=h:w=2000:g=1.5',
    ...(config.deesser ? ['deesser=i=0.35'] : []),
    'agate=threshold=0.030:ratio=6:range=0.010:attack=4:release=200',
    'acompressor=threshold=-21dB:ratio=3:attack=6:release=150:makeup=3dB',
    'loudnorm=I=-16:TP=-2.7:LRA=6',
    // Raise perceived speech level after normalization; leave headroom for codec peaks.
    'volume=2.6dB',
    'alimiter=limit=0.72:level=0:latency=1',
    // FFmpeg 5.1 cannot infer the channel layout across aresample → apad.
    'aresample=24000',
    'aformat=channel_layouts=mono',
    `apad=whole_len=${samples}`,
    `atrim=end_sample=${samples}`,
    'asetpts=N/SR/TB',
  ].join(',');
}
async function normalize(input, mime, duration) {
  check(input.length > 0 && input.length <= 2000000);
  const opus = mime === webm;
  check(opus ? input.readUInt32BE() === 0x1a45dfa3 : input.toString('ascii', 4, 8) === 'ftyp');
  const pcm = await convert(
    input,
    [
      '-f',
      opus ? 'matroska' : 'mov',
      '-codec_whitelist',
      opus ? 'opus' : 'aac',
      '-max_alloc',
      '33554432',
      '-i',
      'pipe:0',
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-f',
      's16le',
    ],
    90000 * 48,
  );
  const ms = Math.ceil(pcm.length / 48);
  check(Math.abs(ms - duration) <= 1000);
  const bytes = await convert(
    pcm,
    [
      '-f',
      's16le',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-i',
      'pipe:0',
      '-af',
      voiceFilter(pcm, filterConfig ??= detectSpeechFilters()),
      '-b:a',
      '64000',
      ...(opus
        ? ['-c:a', 'libopus', '-f', 'webm']
        : ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']),
    ],
    2000000,
  );
  return { bytes, ms };
}
async function clean(db) {
  const { data, error } = await db
    .from(files)
    .select('path')
    .lte('expires_at', new Date().toISOString())
    .order('expires_at')
    .limit(50);
  if (error) throw error;
  if (!data.length) return;
  const paths = data.map((row) => row.path);
  const result = await db.storage.from(bucket).remove(paths);
  if (result.error) throw result.error;
  const deleted = await db.from(files).delete().in('path', paths).lte('expires_at', new Date().toISOString());
  if (deleted.error) throw deleted.error;
}
// A closed HTTP response does not cancel in-flight decoding or storage I/O.
function processingSlots(limit) {
  let active = 0;
  return () => {
    if (active >= limit) return null;
    active++;
    let started = false;
    let released = false;
    function finish() {
      if (!released) {
        released = true;
        active--;
      }
    }
    return {
      start() {
        if (released) return false;
        started = true;
        return true;
      },
      disconnected() {
        if (!started) finish();
      },
      finish,
    };
  };
}
function registerVoiceReview(app, db, verify, userClient) {
  filterConfig ??= detectSpeechFilters();
  console.info(`[voice review] ffmpeg ${filterConfig.version}; denoise=${filterConfig.neural ? 'arnndn+afftdn' : 'afftdn'}; deesser=${filterConfig.deesser ? 'on' : 'off'}`);
  let cleaning = false;
  async function sweep() {
    if (cleaning) return;
    cleaning = true;
    try {
      await clean(db);
    } catch {
      console.warn('Voice cleanup pending');
    } finally {
      cleaning = false;
    }
  }
  setInterval(sweep, 30000).unref();
  void sweep();
  const recent = new Map();
  const takeSlot = processingSlots(4);
  app.post(
    '/api/schach-treff/voice',
    async (req, res, next) => {
      try {
        const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
        const user = token && (await verify(token));
        if (!user || user.is_anonymous) return res.sendStatus(401);
        for (const [id, t] of recent) if (t < Date.now()) recent.delete(id);
        if (res.destroyed) return;
        if (recent.has(user.id)) return res.sendStatus(429);
        const client = userClient(token);
        const slot = takeSlot();
        if (!slot) return res.sendStatus(429);
        recent.set(user.id, Date.now() + 5000);
        res.once('close', slot.disconnected);
        res.locals.slot = slot;
        res.locals.actor = user.id;
        res.locals.client = client;
        next();
      } catch {
        return res.sendStatus(503);
      }
    },
    express.json({ limit: 2700000, inflate: false }),
    // Keep parser errors (which may contain the request body) out of global monitoring.
    (err, req, res, next) => {
      if (err) {
        res.locals.slot?.finish();
        return res.sendStatus(err.status === 413 ? 413 : 400);
      }
      next();
    },
    async (req, res) => {
      const { actor, client, slot } = res.locals;
      if (!slot.start()) return;
      try {
        if (res.destroyed) return;
        const { club_id, audio } = req.body;
        check(typeof club_id === 'string' && uuid.test(club_id) && typeof audio === 'string');
        const review = validate(req.body);
        const member = await client
          .from('chess_club_members')
          .select('user_id')
          .eq('club_id', club_id)
          .eq('user_id', actor)
          .maybeSingle();
        if (res.destroyed) return;
        if (!member.data) return res.sendStatus(403);
        const { bytes, ms } = await normalize(Buffer.from(audio, 'base64'), review.mime, review.duration_ms);
        if (res.destroyed) return;
        const ext = review.mime === webm ? 'webm' : 'mp4';
        const path = [club_id, actor, randomUUID() + '.' + ext].join('/');
        const voice = validate({ ...review, duration_ms: ms });
        if ((await db.from(files).insert({ path })).error) return res.sendStatus(503);
        if (res.destroyed) return;
        const upload = await client.storage
          .from(bucket)
          .upload(path, bytes, { contentType: 'audio/' + ext, upsert: false });
        if (res.destroyed) return;
        if (upload.error) return res.sendStatus(403);
        const result = await db.from('chess_club_messages').insert({
          club_id,
          author_id: actor,
          kind: 'voice',
          body: '🎙',
          voice: { ...voice, audio_path: path },
        });
        return res.sendStatus(result.error ? 503 : 201);
      } catch {
        if (!res.destroyed) return res.sendStatus(400);
      } finally {
        slot.finish();
      }
    },
  );
}
module.exports = { registerVoiceReview, validate, normalize, clean, processingSlots };
