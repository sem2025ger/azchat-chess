const { Chess } = require('chess.js');
const { randomUUID, createHash } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { performance } = require('node:perf_hooks');
const express = require('express');
const bucket = 'schach-treff-voice';
const files = 'schach_voice_files';
const webm = 'audio/webm;codecs=opus';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function check(ok) {
  if (!ok) throw new RangeError('invalid review');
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
function convert(data, args, limit, { measure = false, deadline } = {}) {
  const remaining = deadline === undefined ? 25000 : Math.floor(deadline - performance.now());
  if (remaining < 1) return Promise.reject(Error('processing interrupted'));
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        measure ? 'info' : 'error',
        '-nostats',
        '-filter_threads', '1',
        '-xerror',
        '-threads',
        '1',
        '-protocol_whitelist',
        'pipe',
        ...args,
        'pipe:1',
      ],
      { timeout: Math.min(25000, remaining), killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', measure ? 'pipe' : 'ignore'] },
    );
    const chunks = [];
    let size = 0;
    let summary = '';
    // Only the bounded internal-PCM pass captures stderr, only to read its EBU summary.
    child.stderr?.setEncoding('utf8').on('data', chunk => {
      summary = (summary + chunk).slice(-4096);
    });
    child.on('error', reject);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) child.kill('SIGKILL');
      else chunks.push(chunk);
    });
    child.on('close', (code, signal) => {
      if (size > limit) return reject(new RangeError('audio limit'));
      if (signal) return reject(Error('processing interrupted'));
      if (code !== 0 || !size) return reject(new RangeError('audio'));
      const bytes = Buffer.concat(chunks);
      if (!measure) return resolve(bytes);
      const integrated = Number(summary.match(/Integrated loudness:\s+I:\s+(-?\d+(?:\.\d+)?) LUFS/)?.[1]);
      if (!Number.isFinite(integrated)) return reject(Error('loudness measurement unavailable'));
      resolve({ bytes, integrated });
    });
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
  const gain = peak ? Math.min(26, Math.max(0, -9 - peakDb)) : 0;
  // Avoid the previous 15 dB step at -24 dBFS. Use a lower threshold for
  // recordings with strong peaks so quiet consonants survive between words.
  const gate = (0.005 + Math.min(gain, 20) * 0.00065).toFixed(4);
  const samples = pcm.length / 2;
  return [
    `volume=${gain.toFixed(3)}dB`,
    // Flush RNNoise and FFT latency before trimming to the original length.
    ...(config.neural ? ['apad=pad_len=840'] : []),
    'aresample=48000',
    ...(config.neural
      ? [`arnndn=m=${filterPath(modelPath)}:mix=0.94`, 'aresample=24000', 'afftdn=nr=8:nf=-40:tn=1:gs=5']
      : ['afftdn=nr=14:nf=-45:tn=1']),
    'highpass=f=100',
    'equalizer=f=190:t=q:w=0.9:g=1.0',
    'equalizer=f=250:t=q:w=1.0:g=-2.5',
    'equalizer=f=3200:t=q:w=1.2:g=2.5',
    ...(config.deesser ? ['deesser=i=0.18'] : []),
    `agate=threshold=${gate}:ratio=4:range=0.005:attack=0.3:release=85`,
    'acompressor=threshold=-23dB:ratio=2.5:attack=12:release=210:makeup=3dB',
    'aresample=24000',
    // FFmpeg 5.1 cannot infer the channel layout across aresample → apad.
    'aformat=channel_layouts=mono',
    ...(config.neural ? ['atrim=start_sample=840'] : []),
    `apad=whole_len=${samples}`,
    `atrim=end_sample=${samples}`,
    'asetpts=N/SR/TB',
    'ebur128=framelog=verbose',
  ].join(',');
}
async function normalize(input, mime, duration, stage = () => {}, natural = false) {
  check(input.length > 0 && input.length <= 2000000);
  const opus = mime === webm;
  check(opus ? input.readUInt32BE() === 0x1a45dfa3 : input.toString('ascii', 4, 8) === 'ftyp');
  // Keep the entire DSP pipeline within the previous two-pass time budget.
  const deadline = performance.now() + 50000;
  // Natural captures keep the phone's full bandwidth; older clients keep the 24 kHz chain.
  const rate = natural ? 48000 : 24000;
  const bytesPerMs = rate / 500;
  let pcm = await convert(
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
      String(rate),
      '-f',
      's16le',
    ],
    90000 * bytesPerMs,
    { deadline },
  );
  let ms = Math.ceil(pcm.length / bytesPerMs);
  check(Math.abs(ms - duration) <= 1000);
  // A recorder may end one frame early. Preserve the final move on the
  // recorder clock without moving earlier timestamps or trimming speech.
  if (duration > ms && duration <= 90000 && duration - ms <= 120) {
    pcm = Buffer.concat([pcm, Buffer.alloc(duration * bytesPerMs - pcm.length)]);
    ms = duration;
  }
  // Like a messenger: measure the recording, then only level it and catch peaks.
  // No denoiser, gate, compressor or equalizer: they made speech sound like an old phone.
  if (natural) {
    stage('speech');
    const source = ['-f', 's16le', '-ac', '1', '-ar', '48000', '-i', 'pipe:0'];
    const { integrated } = await convert(pcm, [
      ...source, '-af', 'ebur128=framelog=verbose', '-ac', '1', '-ar', '48000', '-f', 's16le',
    ], 90000 * 96, { measure: true, deadline });
    const gain = integrated <= -65 ? 0 : Math.min(30, -16 - integrated);
    stage('encode');
    const bytes = await convert(pcm, [
      ...source,
      '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.79:attack=5:release=80:level=0:latency=1,aformat=channel_layouts=mono`,
      '-b:a', '96000',
      ...(opus
        ? ['-c:a', 'libopus', '-application', 'audio', '-f', 'webm']
        : ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']),
    ], 2000000, { deadline });
    return { bytes, ms };
  }
  // Measure processed speech at 24 kHz; apply one gain for the whole clip.
  // Dynamic loudnorm oversamples to 192 kHz and rides the gain within a clip.
  stage('speech');
  const measured = await convert(pcm, [
    '-f', 's16le', '-ac', '1', '-ar', '24000', '-i', 'pipe:0',
    '-af', voiceFilter(pcm, filterConfig ??= detectSpeechFilters()),
    '-ac', '1', '-ar', '24000', '-f', 'f32le',
  ], 90000 * 96, { measure: true, deadline });
  // Below the EBU silence floor, never boost the noise. Keep codec peak headroom.
  const gain = measured.integrated <= -65 ? 0 : Math.min(20, -14 - measured.integrated);
  stage('encode');
  const bytes = await convert(
    measured.bytes,
    [
      '-f',
      'f32le',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-i',
      'pipe:0',
      '-af',
      `volume=${gain.toFixed(2)}dB,aresample=48000,alimiter=limit=0.72:level=0:latency=1,aresample=24000,aformat=channel_layouts=mono`,
      '-b:a',
      '64000',
      ...(opus
        ? ['-c:a', 'libopus', '-compression_level', '8', '-f', 'webm']
        : ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']),
    ],
    2000000,
    { deadline },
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
// The existing message primary key is the cross-process idempotency barrier.
// Scope the digest to verified identity and canonical content. Never accept a caller's row id.
function reviewId(actor, club, review, input) {
  // A UUID represents 128 bits, not the entire 256-bit hash.
  const digest = createHash('sha256').update(JSON.stringify([actor, club, review])).update(input).digest().subarray(0, 16);
  digest[6] = (digest[6] & 15) | 128;
  digest[8] = (digest[8] & 63) | 128;
  const hex = digest.toString('hex');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

function traceVoice(req, res, next) {
  const start = performance.now();
  let last = start, stage = 'auth';
  const times = {};
  res.locals.stage = (name) => {
    const now = performance.now();
    times[stage] = Math.round(now - last);
    last = now;
    stage = name;
  };
  res.once('close', () => {
    const end = stage;
    res.locals.stage('done');
    console.info('[voice timing]', JSON.stringify({
      status: res.writableFinished ? res.statusCode : 499, end, times,
      total: Math.round(performance.now()-start),
    }));
  });
  next();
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
    ['/api/schach-treff/voice', '/api/schach-treff/voice/retry'],
    traceVoice,
    async (req, res, next) => {
      try {
        const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
        const user = token && (await verify(token));
        if (!user || user.is_anonymous) return res.sendStatus(401);
        for (const [id, t] of recent) if (t < Date.now()) recent.delete(id);
        if (res.destroyed) return;
        if (recent.has(user.id)) return res.set('Retry-After', '5').sendStatus(429);
        const client = userClient(token);
        const slot = takeSlot();
        if (!slot) return res.set('Retry-After', '5').sendStatus(429);
        recent.set(user.id, Date.now() + 5000);
        res.once('close', slot.disconnected);
        res.locals.slot = slot;
        res.locals.stage('body');
        res.locals.actor = user.id;
        res.locals.client = client;
        next();
      } catch {
        return res.sendStatus(503);
      }
    },
    // Preserve JSON for older clients. New ones upload the original Blob without Base64 expansion.
    express.raw({ type: 'multipart/form-data', limit: 2030000, inflate: false }),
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
      const { actor, client, slot, stage } = res.locals;
      if (!slot.start()) return;
      try {
        if (res.destroyed) return;
        stage('validation');
        let review, input, club_id, natural;
        try {
          let meta = req.body;
          if (Buffer.isBuffer(meta)) {
            const form = await new Response(meta, {headers: {'Content-Type': req.get('content-type')}}).formData();
            const file = form.get('audio');
            const fields = form.get('review');
            check(typeof fields === 'string' && fields.length <= 20000 && file instanceof Blob);
            meta = JSON.parse(fields);
            input = Buffer.from(await file.arrayBuffer());
          } else {
            check(typeof meta.audio === 'string');
            input = Buffer.from(meta.audio, 'base64');
          }
          club_id = meta.club_id;
          check(typeof club_id === 'string' && uuid.test(club_id));
          review = validate(meta);
          natural = meta.capture === 'natural';
        } catch {
          return res.sendStatus(400);
        }
        check(input.length > 0 && input.length <= 2000000);
        const id = reviewId(actor, club_id, review, input);
        const lookup = () => db.from('chess_club_messages').select('id,deleted_at')
          .eq('club_id', club_id).eq('author_id', actor).eq('kind','voice').eq('id',id).maybeSingle();
        stage('membership');
        const member = await client
          .from('chess_club_members')
          .select('user_id')
          .eq('club_id', club_id)
          .eq('user_id', actor)
          .maybeSingle();
        if (res.destroyed) return;
        if (member.error) return res.sendStatus(503);
        if (!member.data) return res.sendStatus(403);
        if (req.path.endsWith('/retry')) {
          stage('reconcile');
          const existing = await lookup();
          if (existing.error) return res.sendStatus(503);
          if (existing.data) return res.sendStatus(existing.data.deleted_at ? 410 : 200);
        }
        stage('decode');
        const { bytes, ms } = await normalize(input, review.mime, review.duration_ms, stage, natural);
        check((review.moves.at(-1)?.t_ms ?? 0) <= ms);
        if (res.destroyed) return;
        const ext = review.mime === webm ? 'webm' : 'mp4';
        const path = [club_id, actor, randomUUID() + '.' + ext].join('/');
        const voice = validate({ ...review, duration_ms: ms });
        stage('reserve');
        if ((await db.from(files).insert({ path })).error) return res.sendStatus(503);
        if (res.destroyed) return;
        stage('upload');
        const upload = await client.storage
          .from(bucket)
          .upload(path, bytes, { contentType: 'audio/' + ext, upsert: false });
        if (res.destroyed) return;
        if (upload.error) return res.sendStatus(Number(upload.error.statusCode) === 403 ? 403 : 503);
        stage('publish');
        const message = {
          id,
          club_id,
          author_id: actor,
          kind: 'voice',
          body: '🎙',
          voice: { ...voice, audio_path: path },
        };
        const result = await db.from('chess_club_messages').insert(message);
        if (result.error) {
          // A concurrent retry may have won, or the database response may have been lost.
          // Its unused reservation expires via the existing sweeper.
          stage('reconcile');
          const existing = await lookup();
          if (existing.data) return res.sendStatus(existing.data.deleted_at ? 410 : 200);
          return res.sendStatus(503);
        }
        return res.status(201).json({ ...message, created_at: new Date().toISOString() });
      } catch (error) {
        if (!res.destroyed) return res.sendStatus(error instanceof RangeError ? 400 : 503);
      } finally {
        slot.finish();
      }
    },
  );
}
module.exports = { registerVoiceReview, validate, normalize, clean, processingSlots };
