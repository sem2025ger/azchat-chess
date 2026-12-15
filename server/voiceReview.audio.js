const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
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
test('authenticated HTTP handler decodes and posts a 20-second review with three moves', async (t) => {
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
  const duration_ms = 20000;
  const moves = [...review.moves, { uci: 'e7e5', san: 'e5', t_ms: 1600 },
    { uci: 'g1f3', san: 'Nf3', t_ms: 2650 }];
  const audio = sample(20).toString('base64');
  const send = (token) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/schach-treff/voice', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...review,
        club_id,
        author_id: randomUUID(),
        audio_path: 'unsafe',
        duration_ms,
        moves,
        audio,
      }),
    });
  assert.equal((await send('bad')).status, 401);
  assert.equal((await send('ok')).status, 201);
  assert(uploaded && path.startsWith(club_id + '/' + id + '/'));
  assert.equal(message.author_id, id);
  assert.equal(message.voice.audio_path, path);
  assert.equal(message.kind, 'voice');
  assert.deepEqual(message.voice.moves, moves);
  assert(Math.abs(message.voice.duration_ms - duration_ms) <= 50);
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

const rate = 24000;
const dbfs = (power) => 10 * Math.log10(power);
function meanSquare(samples, start = 0, end = samples.length) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i] ** 2;
  return sum / (end - start);
}
function decodePcm(input, filter) {
  const pcm = execFileSync('ffmpeg', [
    '-v', 'error', '-i', 'pipe:0', ...(filter ? ['-af', filter] : []),
    '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1',
  ], { input });
  return Float64Array.from({ length: pcm.length / 4 }, (_, i) => pcm.readFloatLE(i * 4));
}
function floatPcm(samples) {
  const input = Buffer.alloc(samples.length * 4);
  samples.forEach((v, i) => input.writeFloatLE(v, i * 4));
  return input;
}
function encodeFixture(samples, mp4, bitrate = '128k') {
  const input = floatPcm(samples);
  return execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-b:a', bitrate,
    ...(mp4
      ? ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
      : ['-c:a', 'libopus', '-f', 'webm']),
    'pipe:1',
  ], { input });
}
function measureEbu(input, mp4) {
  const r = spawnSync('ffmpeg', [
    '-nostdin', '-hide_banner', '-i', 'pipe:0', '-af', 'ebur128=peak=true', '-f', 'null', '-',
  ], { input, encoding: 'utf8' });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  // The loudness filter can raise AAC's encoded sample rate unless the chain resamples.
  assert.match(r.stderr, mp4
    ? /Stream #0:0[^\n]*Audio: aac[^\n]*24000 Hz, mono/
    : /Stream #0:0[^\n]*Audio: opus[^\n]*48000 Hz, mono/);
  const summary = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const integrated = summary.match(/\bI:\s*(-?[\d.]+) LUFS/);
  const truePeak = summary.match(/True peak:\s*Peak:\s*(-?[\d.]+) dBFS/);
  assert(integrated && truePeak, summary);
  return { lufs: Number(integrated[1]), peak: Number(truePeak[1]) };
}
function speechFixture() {
  const rawNoise = execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:seed=17:r=24000:d=8', '-f', 'f32le', 'pipe:1',
  ]);
  const noise = Float64Array.from({ length: rawNoise.length / 4 }, (_, i) => rawNoise.readFloatLE(i * 4));
  const noiseGain = 10 ** (-55 / 20) / Math.sqrt(meanSquare(noise));
  let peak = 0;
  const speech = noise.map((_, i) => {
    const t = i / rate;
    if (t < 0.25 || (t >= 3.25 && t < 4.75) || t > 7.75) return 0;
    const phase = 2 * Math.PI * 200 * t;
    const pulse = (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t)) ** 1.5;
    const voiced = pulse * (Math.sin(phase) + 0.55 * Math.sin(2 * phase) + 0.33 * Math.sin(3 * phase)
      + 0.24 * Math.sin(5 * phase) + 0.18 * Math.sin(8 * phase));
    peak = Math.max(peak, Math.abs(voiced));
    return voiced;
  });
  return speech.map((v, i) => 10 ** (-35 / 20) * v / peak + noiseGain * noise[i]);
}
const gap = (pcm) => dbfs(meanSquare(pcm, 3.5 * rate, 4.5 * rate));
const voiced = (pcm) => dbfs((meanSquare(pcm, 0.5 * rate, 3 * rate) + meanSquare(pcm, 5 * rate, 7.5 * rate)) / 2);
for (const mp4 of [false, true]) {
  const format = mp4 ? 'MP4' : 'WebM';
  const contentType = mp4 ? 'audio/mp4' : mime;
  test(`${format}: speech loudness, true peak, and one-second gap noise`, async () => {
    const input = encodeFixture(speechFixture(), mp4);
    const before = decodePcm(input);
    const { bytes, ms } = await normalize(input, contentType, 8000);
    const after = decodePcm(bytes);
    const { lufs, peak } = measureEbu(bytes, mp4);
    const gapIn = gap(before);
    const gapOut = gap(after);
    const improvement = (voiced(after) - gapOut) - (voiced(before) - gapIn);
    const delta = after.length / 24 - ms;
    console.log(`${format} speech: ${lufs} LUFS, ${peak} dBTP, gap ${gapIn.toFixed(2)} → ${gapOut.toFixed(2)} dBFS RMS, relative improvement ${improvement.toFixed(2)} dB, duration delta ${delta.toFixed(2)} ms`);
    assert(lufs >= -15.6 && lufs <= -13.6, `integrated loudness: ${lufs} LUFS`);
    assert(peak <= -1, `true peak: ${peak} dBTP`);
    assert(gapOut <= gapIn && improvement >= 10, 'the pause must not get louder, and gap-to-speech separation must improve by 10 dB');
    assert(Math.abs(delta) <= 50, `duration delta: ${delta} ms`);
  });
  test(`${format}: loud voice input does not clip and keeps its duration`, async () => {
    const loud = Float64Array.from({ length: 3 * rate }, (_, i) =>
      10 ** (-1 / 20) * Math.sin(2 * Math.PI * 440 * i / rate));
    const { bytes, ms } = await normalize(encodeFixture(loud, mp4), contentType, 3000);
    const { peak } = measureEbu(bytes, mp4);
    const delta = decodePcm(bytes).length / 24 - ms;
    console.log(`${format} loud: ${peak} dBTP, duration delta ${delta.toFixed(2)} ms`);
    assert(peak <= -0.4, `loud input true peak: ${peak} dBTP`);
    assert(Math.abs(delta) <= 50, `duration delta: ${delta} ms`);
  });
}

// Retain the previous QA pipeline as a comparison oracle, independent of Git history.
const previousQaFilter = 'afftdn=nr=12:nf=-40:tn=1,highpass=f=90,lowpass=f=11000,agate=threshold=0.015:ratio=3:attack=5:release=180,acompressor=threshold=-22dB:ratio=3.5:attack=8:release=160:makeup=4dB,loudnorm=I=-16:TP=-1.5:LRA=7,alimiter=limit=0.89:level=0,aresample=24000';
const runFfmpeg = (args, input) => execFileSync('ffmpeg', [
  '-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe', ...args,
], { input });
function previousQaOutput(input, mp4) {
  const pcm = runFfmpeg([
    '-f', mp4 ? 'mov' : 'matroska', '-codec_whitelist', mp4 ? 'aac' : 'opus',
    '-max_alloc', '33554432', '-i', 'pipe:0', '-map', '0:a:0',
    '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1',
  ], input);
  return runFfmpeg([
    '-f', 's16le', '-ac', '1', '-ar', String(rate), '-i', 'pipe:0',
    '-af', previousQaFilter, '-b:a', '64000',
    ...(mp4
      ? ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
      : ['-c:a', 'libopus', '-f', 'webm']),
    'pipe:1',
  ], pcm);
}
const pauseStart = Math.round(2.84 * rate);
const pauseEnd = pauseStart + Math.round(1.1 * rate);
function speechPower(samples, spokenLength) {
  return (meanSquare(samples, Math.round(0.1 * rate), pauseStart)
    + meanSquare(samples, pauseEnd, Math.min(samples.length, spokenLength))) / 2;
}
function makeRealSpeechCases() {
  const clip = decodePcm(readFileSync(join(__dirname, 'test/fixtures/voice-clarity-raven.wav')));
  const spoken = new Float64Array(clip.length + pauseEnd - pauseStart);
  spoken.set(clip.slice(0, pauseStart));
  spoken.set(clip.slice(pauseStart), pauseEnd);
  const rawArgs = ['-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0'];
  const echo = execFileSync('ffmpeg', ['-nostdin', '-v', 'error',
    ...rawArgs, '-af', 'aecho=0.8:0.7:40|70:0.35|0.25', '-f', 'f32le', 'pipe:1',
  ], { input: floatPcm(spoken) });
  const reverberant = Float64Array.from({ length: echo.length / 4 }, (_, i) => echo.readFloatLE(i * 4));
  const pink = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi',
    '-i', `anoisesrc=color=pink:seed=17:r=${rate}:d=${reverberant.length / rate}`,
    '-f', 'f32le', 'pipe:1',
  ]);
  const noise = Float64Array.from({ length: pink.length / 4 }, (_, i) => pink.readFloatLE(i * 4));
  return { spoken, reverberant, noise };
}
let realSpeechCases;
for (const kind of ['noise', 'echo', 'both']) {
  for (const level of [-35, -6]) {
    for (const mp4 of [false, true]) {
      const format = mp4 ? 'MP4' : 'WebM';
      test(`Real speech ${kind}, ${level} dBFS, ${format}: +20 dB SNR acceptance`, async () => {
        const { spoken, reverberant, noise } = realSpeechCases ??= makeRealSpeechCases();
        const signal = kind === 'noise' ? spoken : reverberant;
        // Noise is 20 dB below speech (not 20 dB above it).
        const noiseGain = kind === 'echo' ? 0
          : Math.sqrt(speechPower(signal, spoken.length) / meanSquare(noise)) / 10;
        const mixed = signal.map((v, i) => v + noiseGain * noise[i]);
        const max = mixed.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);
        const input = encodeFixture(mixed.map(v => v * 10 ** (level / 20) / max), mp4, '112k');
        const started = performance.now();
        const { bytes, ms } = await normalize(input, mp4 ? 'audio/mp4' : mime, Math.round(mixed.length / 24));
        const elapsed = Math.round(performance.now() - started);
        const before = previousQaOutput(input, mp4);
        const { lufs, peak } = measureEbu(bytes, mp4);
        const beforePcm = decodePcm(before);
        const afterPcm = decodePcm(bytes);
        const pause = (pcm) => dbfs(meanSquare(pcm, pauseStart + 1200, pauseStart + 1200 + rate));
        const band = (media, pcm) => dbfs(speechPower(
          decodePcm(media, 'highpass=f=2000,lowpass=f=4000'), spoken.length,
        ) / speechPower(pcm, spoken.length));
        const gapImprovement = pause(beforePcm) - pause(afterPcm);
        const bandImprovement = band(bytes, afterPcm) - band(before, beforePcm);
        const delta = afterPcm.length / 24 - ms;
        console.log(`${format} ${kind} ${level} dBFS: ${lufs} LUFS, ${peak} dBTP; pause ${pause(beforePcm).toFixed(2)} → ${pause(afterPcm).toFixed(2)} dBFS, band +${bandImprovement.toFixed(2)} dB, Δ${delta.toFixed(2)} ms, ${elapsed} ms local`);
        assert(lufs >= -15.6 && lufs <= -13.6, `integrated loudness: ${lufs} LUFS`);
        assert(peak <= -1, `true peak: ${peak} dBTP`);
        assert(gapImprovement >= 12, `pause noise reduction: ${gapImprovement} dB`);
        assert(bandImprovement > 0, `2–4 kHz relative speech energy: ${bandImprovement} dB`);
        assert(Math.abs(delta) <= 50, `duration delta: ${delta} ms`);
      });
    }
  }
}

// Identical speech at three levels, including a quiet phrase between louder ones.
// Compare decoded speech power, not integrated clip loudness which hides dropouts.
for (const mp4 of [false, true]) {
  test('quiet phrases retain speech energy ' + (mp4 ? 'MP4' : 'WebM'), async () => {
    const source = decodePcm(readFileSync(join(__dirname, 'test/fixtures/voice-clarity-raven.wav'))).slice(0, 2 * rate);
    const peak = source.reduce((p, value) => Math.max(p, Math.abs(value)), 0);
    const levels = [0, -12, -18, -24, 0];
    const samples = new Float64Array(source.length * levels.length);
    levels.forEach((level, index) => {
      samples.set(source.map(x => x * 0.5 / peak * 10 ** (level / 20)), index * source.length);
    });
    const input = encodeFixture(samples, mp4);
    const { bytes } = await normalize(input, mp4 ? 'audio/mp4' : mime, 10000);
    const result = decodePcm(bytes);
    const power = i => dbfs(meanSquare(result, (2*i+0.25)*rate, (2*i+1.75)*rate));
    const delta = levels.map((_, i) => power(i) - power(0));
    console.log('Phrase levels dB', delta.map(x => x.toFixed(1)));
    assert(delta[1] > -16 && delta[2] > -23 && delta[3] > -40);
    assert(Math.abs(delta[4]) < 3);
  });
}

test('lost reply, process restart, duplicate publication and deleted-message retry', async t => {
  const { randomUUID } = require('node:crypto');
  const actor = randomUUID(), club_id = randomUUID();
  const body = new FormData();
  body.append('review', JSON.stringify({ ...review, club_id }));
  body.append('audio', new Blob([sample(2)], { type: mime }), 'review.webm');
  const rows = new Map();
  // Match the database's UUID column contract for both inserts and lookups.
  const messageId = /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const invalidUuid = { error: { code: '22P02' } };
  let uploads = 0;
  const db = {
    from(table) {
      let id;
      return {
        select() { return this; }, lte() { return this; }, order() { return this; }, limit: () => ({ data: [] }),
        eq(key, value) { if (key === 'id') id = value; return this; },
        maybeSingle: () => messageId.test(id) ? { data: rows.get(id) } : invalidUuid,
        insert(row) {
          if (table !== 'chess_club_messages') return {};
          if (!messageId.test(row.id)) return invalidUuid;
          if (rows.has(row.id)) return { error: { code: '23505' } };
          rows.set(row.id, row);
          return {};
        },
      };
    },
  };
  const client = {
    from: () => client, select: () => client, eq: () => client,
    maybeSingle: () => ({ data: { user_id: actor } }),
    storage: { from: () => ({ upload: () => { uploads++; return {}; } }) },
  };
  async function send(suffix) {
    // Fresh app simulates separate Render instances without shared memory.
    const app = require('express')();
    require('./voiceReview').registerVoiceReview(app, db, async () => ({ id: actor }), () => client);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await require('node:events').once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/api/schach-treff/voice' + suffix;
    return (await fetch(url, { method: 'POST', headers: {
      Authorization: 'Bearer test',
    }, body })).status;
  }
  assert.equal(await send(''), 201);
  assert.equal(await send('/retry'), 200);
  assert.equal(uploads, 1);
  assert.equal(await send(''), 200);
  assert.equal(rows.size, 1);
  rows.values().next().value.deleted_at = new Date().toISOString();
  assert.equal(await send('/retry'), 410);
  assert.equal(rows.size, 1);
});

test('loudness measurement does not turn an empty recording into audible noise', async () => {
  for (const mp4 of [false, true]) {
    const input = encodeFixture(new Float64Array(2 * rate), mp4);
    const stages = [];
    const { bytes, ms } = await normalize(input, mp4 ? 'audio/mp4' : mime, 2000, stage => stages.push(stage));
    const decoded = decodePcm(bytes);
    assert.deepEqual(stages, ['speech', 'encode']);
    assert(Math.abs(decoded.length / 24 - ms) <= 50);
    assert(dbfs(meanSquare(decoded)) < -80);
  }
});

test('a short final codec frame does not lose the last move', async () => {
  const { ms, bytes } = await normalize(sample(2), mime, 2050);
  assert.equal(ms, 2050);
  assert(Math.abs(decodePcm(bytes).length / 24 - ms) < 10);
});

// Checking only duration misses a delayed track with a truncated ending.
// Compare both ends of a real recording to the decoded input, including AAC priming.
for (const mp4 of [false, true]) {
  test('speech stays aligned with the move clock ' + (mp4 ? 'MP4' : 'WebM'), async () => {
    const source = decodePcm(readFileSync(join(__dirname, 'test/fixtures/voice-clarity-raven.wav')));
    const input = encodeFixture(source, mp4);
    const before = decodePcm(input);
    const { bytes } = await normalize(input, mp4 ? 'audio/mp4' : mime, Math.round(source.length / 24));
    const after = decodePcm(bytes);
    for (const start of [rate / 2, before.length - rate]) {
      let best = -1, offset = 0;
      for (let lag = -480; lag <= 2400; lag++) {
        let dot = 0, x2 = 0, y2 = 0;
        for (let i = start; i < start + rate / 2; i += 4) {
          const x = before[i], y = after[i + lag];
          dot += x * y;
          x2 += x * x;
          y2 += y * y;
        }
        const score = dot / Math.sqrt(x2 * y2);
        if (score > best) { best = score; offset = lag; }
      }
      console.log('Alignment ms', offset / 24, 'correlation', best.toFixed(3));
      assert(best > 0.3);
      assert(Math.abs(offset / 24) <= (mp4 ? 50 : 10));
    }
  });
}

// Natural captures: the phone's own sound at full bandwidth, only levelled.
const fullRate = 48000;
function pcm48(input, filter = 'anull') {
  const pcm = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', 'pipe:0', '-af', filter,
    '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { input, maxBuffer: 1e8 });
  return Float64Array.from({ length: pcm.length / 4 }, (_, i) => pcm.readFloatLE(i * 4));
}
// Encode like MediaRecorder with a 500 ms timeslice.
function encodeNatural(mp4, args, input) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args, '-ac', '1', '-ar', '48000', '-b:a', '96k',
    ...(mp4
      ? ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-frag_duration', '500000', '-f', 'mp4']
      : ['-c:a', 'libopus', '-f', 'webm']),
    'pipe:1'], { input, maxBuffer: 1e8 });
}
const raven = () => readFileSync(join(__dirname, 'test/fixtures/voice-clarity-raven.wav'));
function offsetMs(before, after, start) {
  let best = -1, offset = 0;
  for (let lag = -960; lag <= 4800; lag++) {
    let dot = 0, x2 = 0, y2 = 0;
    for (let i = start; i < start + fullRate / 2; i += 5) {
      const x = before[i], y = after[i + lag] ?? 0;
      dot += x * y; x2 += x * x; y2 += y * y;
    }
    const score = dot / Math.sqrt(x2 * y2);
    if (score > best) { best = score; offset = lag; }
  }
  assert(best > 0.9, `correlation ${best}`);
  return offset / 48;
}
for (const mp4 of [false, true]) {
  const format = mp4 ? 'MP4' : 'WebM';
  const type = mp4 ? 'audio/mp4' : mime;
  test(`natural ${format}: levelled, in sync and otherwise untouched`, async () => {
    const input = encodeNatural(mp4, ['-i', 'pipe:0', '-af', 'volume=-15dB'], raven());
    const { bytes, ms } = await normalize(input, type, 5700, undefined, true);
    const before = pcm48(input), after = pcm48(bytes);
    const log = spawnSync('ffmpeg', ['-hide_banner', '-i', 'pipe:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'],
      { input: bytes, encoding: 'utf8' }).stderr;
    assert.match(log, /Audio: (opus|aac)[^\n]*48000 Hz, mono/);
    const summary = log.slice(log.lastIndexOf('Summary:'));
    const lufs = Number(summary.match(/\bI:\s*(-?[\d.]+) LUFS/)[1]);
    const peak = Number(summary.match(/Peak:\s*(-?[\d.]+) dBFS/)[1]);
    const sync = [fullRate / 2, before.length - fullRate].map(start => offsetMs(before, after, start));
    const shift = Math.round(sync[0] * 48);
    const frames = [];
    for (let i = 0; i + 960 + shift <= Math.min(before.length, after.length - shift); i += 960)
      frames.push([dbfs(meanSquare(before, i, i + 960) + 1e-14), dbfs(meanSquare(after, i + shift, i + shift + 960) + 1e-14)]);
    const top = Math.max(...frames.map(([level]) => level));
    const change = (from, to) => {
      const picked = frames.filter(([level]) => level <= top - from && level > top - to);
      assert(picked.length > 5);
      return picked.reduce((sum, [a, b]) => sum + b - a, 0) / picked.length;
    };
    const quiet = change(15, 25) - change(0, 15);
    console.log(`natural ${format}`, { lufs, peak, sync, quiet: quiet.toFixed(2), ms });
    assert(lufs >= -17.5 && lufs <= -15, `loudness ${lufs}`);
    assert(peak <= -1, `true peak ${peak}`);
    assert(Math.abs(quiet) <= 1, `quiet speech changed by ${quiet} dB`);
    assert(sync.every(value => Math.abs(value) <= (mp4 ? 50 : 10)), `sync ${sync}`);
  });
  test(`natural ${format}: full bandwidth survives`, async () => {
    const input = encodeNatural(mp4, ['-i', 'pipe:0', '-f', 'lavfi', '-i', 'sine=frequency=15000:sample_rate=48000:duration=5.7',
      '-filter_complex', '[0:a]aresample=48000,volume=-12dB[a];[1:a]volume=-12dB[b];[a][b]amix=inputs=2:normalize=0'], raven());
    const { bytes } = await normalize(input, type, 5700, undefined, true);
    const band = (media, filter) => dbfs(meanSquare(pcm48(media, filter), fullRate, 4 * fullRate));
    const gain = filter => band(bytes, filter) - band(input, filter);
    const loss = gain('lowpass=f=4000') - gain('highpass=f=13000,highpass=f=13000');
    console.log(`natural ${format} 15 kHz loss ${loss.toFixed(2)} dB`);
    assert(Math.abs(loss) <= 3);
  });
  test(`natural ${format}: silence stays silent and a full-length clip fits`, async () => {
    const silent = encodeNatural(mp4, ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '2']);
    const quiet = await normalize(silent, type, 2000, undefined, true);
    assert(dbfs(meanSquare(pcm48(quiet.bytes)) + 1e-14) < -80);
    const long = encodeNatural(mp4, ['-stream_loop', '-1', '-i', join(__dirname, 'test/fixtures/voice-clarity-raven.wav'), '-t', '89.5']);
    const { bytes, ms } = await normalize(long, type, 89500, undefined, true);
    assert(bytes.length < 2000000 && Math.abs(ms - 89500) <= 100);
  });
}

test('only a natural mark selects natural sound, and the mark is not stored', async t => {
  const { randomUUID } = require('node:crypto');
  const actor = randomUUID(), published = [], uploads = [];
  const db = {
    from: table => ({
      select() { return this; }, lte() { return this; }, order() { return this; }, limit: () => ({ data: [] }),
      insert(row) { if (table === 'chess_club_messages') published.push(row); return {}; },
    }),
  };
  const client = {
    from: () => client, select: () => client, eq: () => client,
    maybeSingle: () => ({ data: { user_id: actor } }),
    storage: { from: () => ({ upload: (_, bytes) => { uploads.push(bytes); return {}; } }) },
  };
  const input = encodeNatural(false, ['-i', 'pipe:0'], raven());
  for (const capture of [undefined, 'raw', 'natural']) {
    const app = require('express')();
    require('./voiceReview').registerVoiceReview(app, db, async () => ({ id: actor }), () => client);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await require('node:events').once(server, 'listening');
    const body = new FormData();
    body.append('review', JSON.stringify({ ...review, duration_ms: 5700, club_id: randomUUID(), capture }));
    body.append('audio', new Blob([input], { type: mime }), 'review.webm');
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/schach-treff/voice',
      { method: 'POST', headers: { Authorization: 'Bearer test' }, body });
    assert.equal(response.status, 201);
  }
  const [legacy, natural] = await Promise.all([false, true].map(async mode =>
    pcm48((await normalize(input, mime, 5700, undefined, mode)).bytes)));
  const matches = (bytes, expected) => pcm48(bytes).every((v, i) => Math.abs(v - expected[i]) < 1e-3);
  assert(matches(uploads[0], legacy) && matches(uploads[1], legacy) && matches(uploads[2], natural));
  assert(!matches(uploads[2], legacy));
  assert(published.length === 3 && published.every(row => !('capture' in row.voice)));
});
