const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { DEFAULT_POSITION } = require('chess.js');
const { normalize, validate, clean } = require('./voiceReview');
const mime = 'audio/webm;codecs=opus';
const review = {
  start_fen: DEFAULT_POSITION,
  duration_ms: 2000,
  mime,
  moves: [{ uci: 'e2e4', san: 'e4', t_ms: 500 }],
};
test('server verifies move line, timing, MIME, length and FEN', () => {
  assert.deepEqual(validate(review), review);
  for (const change of [
    { duration_ms: 90001 },
    { duration_ms: 499 },
    { start_fen: 'no' },
    { mime: 'text/plain' },
    { moves: Array(121).fill(review.moves[0]) },
    { moves: [{ uci: 'e2e5', san: 'e5', t_ms: 0 }] },
    { moves: [{ uci: 'e2e4', san: 'e5', t_ms: 0 }] },
    { moves: [...review.moves, { uci: 'e7e5', san: 'e5', t_ms: 500 }] },
  ])
    assert.throws(() => validate({ ...review, ...change }));
});
function sample(seconds, mp4 = false) {
  return execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440',
    '-t',
    String(seconds),
    '-b:a',
    '32k',
    ...(mp4
      ? ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
      : ['-c:a', 'libopus', '-f', 'webm']),
    'pipe:1',
  ]);
}
for (const mp4 of [true, false])
  test('decode, measure and encode ' + (mp4 ? 'MP4' : 'WebM'), async () => {
    const { ms, bytes } = await normalize(sample(2, mp4), mp4 ? 'audio/mp4' : mime, 2000);
    assert(Math.abs(ms - 2000) < 100 && bytes.length > 100);
  });
test('actual audio >90 s or 2 MB, fake duration, invalid media and MIME mismatch rejected', async () => {
  await assert.rejects(normalize(sample(91), mime, 90000));
  await assert.rejects(normalize(Buffer.alloc(2000001), mime, 1000));
  await assert.rejects(normalize(sample(3), mime, 1000));
  await assert.rejects(normalize(Buffer.from('audio'), mime, 1000));
  await assert.rejects(normalize(sample(1, true), mime, 1000));
});
test('storage cleanup retries after failure', async () => {
  let calls = 0,
    deleted = 0;
  const db = {
    from: () => db,
    select: () => db,
    lte: () => db,
    order: () => db,
    limit: () => ({ data: [{ path: 'x' }] }),
    storage: {
      from: () => ({
        remove: (paths) => {
          assert.deepEqual(paths, ['x']);
          return { error: ++calls === 1 ? Error() : null };
        },
      }),
    },
    delete: () => {
      deleted++;
      return db;
    },
    in: () => db,
  };
  await assert.rejects(clean(db));
  assert.equal(deleted, 0);
  await clean(db);
  assert.equal(deleted, 1);
});
test('authenticated HTTP handler binds author, reserves a random path and uploads before insert', async (t) => {
  const express = require('express'),
    app = express();
  const { randomUUID } = require('node:crypto');
  const club_id = randomUUID(),
    id = randomUUID();
  let path, uploaded, message;
  const db = {
    from: (table) => ({
      select: () => db,
      insert: (row) => {
        if (table === 'schach_voice_files') path = row.path;
        else message = row;
        return { error: null };
      },
    }),
    lte: () => db,
    order: () => db,
    limit: () => ({ data: [] }),
  };
  const client = {
    from: () => client,
    select: () => client,
    eq: () => client,
    maybeSingle: () => ({ data: { user_id: id } }),
    storage: {
      from: () => ({
        upload: (key, bytes) => {
          uploaded = key === path && bytes.length > 0;
          return { error: null };
        },
      }),
    },
  };
  require('./voiceReview').registerVoiceReview(
    app,
    db,
    async (token) => (token === 'ok' ? { id } : null),
    () => client,
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await require('node:events').once(server, 'listening');
  const send = (token) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/schach-treff/voice', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...review,
        club_id,
        author_id: randomUUID(),
        audio_path: 'unsafe',
        audio: sample(2).toString('base64'),
      }),
    });
  assert.equal((await send('bad')).status, 401);
  assert.equal((await send('ok')).status, 201);
  assert(uploaded && path.startsWith(club_id + '/' + id + '/'));
  assert.equal(message.author_id, id);
  assert.equal(message.voice.audio_path, path);
  assert.equal(message.kind, 'voice');
});

test('processing slots stay occupied after disconnect until in-flight work finishes', () => {
  const take = require('./voiceReview').processingSlots(1);
  const processing = take();
  assert.equal(processing.start(), true);
  processing.disconnected();
  assert.equal(take(), null);
  processing.finish();
  processing.finish();

  const parsing = take();
  assert.equal(take(), null);
  parsing.disconnected();
  assert.equal(parsing.start(), false);

  const next = take();
  assert.equal(next.start(), true);
  assert.equal(take(), null);
  next.finish();
});

test('published audio lifts quiet input, limits loud input and preserves timing', async () => {
  const samples = [];
  for (const mp4 of [false, true]) {
    const format = mp4 ? 'MP4' : 'WebM';
    for (const inputDb of [-35, -1]) {
      const input = execFileSync('ffmpeg', [
        '-v', 'error', '-f', 'lavfi', '-i',
        `aevalsrc=${10 ** (inputDb / 20)}*sin(2*PI*440*t):s=24000:d=3`,
        '-b:a', '128k',
        ...(mp4
          ? ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
          : ['-c:a', 'libopus', '-f', 'webm']),
        'pipe:1',
      ]);
      const { bytes, ms } = await normalize(input, mp4 ? 'audio/mp4' : mime, 3000);
      const decoded = execFileSync('ffmpeg', [
        '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '24000', '-f', 'f32le', 'pipe:1',
      ], { input: bytes });
      let peak = 0;
      for (let i = 0; i < decoded.length; i += 4) peak = Math.max(peak, Math.abs(decoded.readFloatLE(i)));
      const peakDb = 20 * Math.log10(peak);
      const outputMs = decoded.length / (4 * 24);
      console.log(`${format} ${inputDb} dBFS: peak ${peakDb.toFixed(2)} dBFS, PCM ${ms} ms, output ${outputMs.toFixed(2)} ms`);
      samples.push({ format, inputDb, peakDb, ms, outputMs });
    }
  }
  for (const { format, inputDb, peakDb, ms, outputMs } of samples) {
    assert(Math.abs(outputMs - ms) <= 50, `${format} ${inputDb}: output duration differs by ${outputMs - ms} ms`);
    if (inputDb === -35) assert(peakDb >= -6 && peakDb <= -0.5, `${format} quiet peak: ${peakDb} dBFS`);
    else assert(peakDb <= -0.4, `${format} loud peak: ${peakDb} dBFS`);
  }
});
