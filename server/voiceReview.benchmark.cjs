// Offline QA only. No HTTP, database writes, credentials or per-recording logs.
// node voiceReview.benchmark.cjs ./baseline/voiceReview.js clip.webm 17000 12
const fs = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const [baseline, clip, duration, count = '12'] = process.argv.slice(2);
const pairs = Number(count), ms = Number(duration);
if (!Number.isInteger(ms) || ms < 1 || ms > 90000 || !Number.isInteger(pairs) || pairs < 2 || pairs > 50)
  throw Error('Expected duration in ms and 2–50 pairs');
const input = fs.readFileSync(clip);
const mime = clip.endsWith('.webm') ? 'audio/webm;codecs=opus' : 'audio/mp4';
const versions = { A: require(resolve(baseline)), B: require('./voiceReview') };
if (versions.A === versions.B) throw Error('Use two separate checkouts');
async function run(version) {
  const started = performance.now();
  const times = {};
  let phase = 'decode', last = started;
  function mark(next) {
    const now = performance.now();
    times[phase] = +(now - last).toFixed(2);
    phase = next;
    last = now;
  }
  const output = await versions[version].normalize(input, mime, ms, mark);
  mark('done');
  return { version, ...times, total: +(last - started).toFixed(2), duration: output.ms, bytes: output.bytes.length };
}
async function main() {
  console.log(JSON.stringify({ sha256: createHash('sha256').update(input).digest('hex'), ms, pairs }));
  await run('A');
  await run('B');
  for (let pair = 1; pair <= pairs; pair++) {
    for (const version of pair % 2 ? 'AB' : 'BA') {
      console.log(JSON.stringify({ pair, ...await run(version) }));
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
