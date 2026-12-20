'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createGermanyNewsHandler } = require('./clubsNrwNews');

const feeds = ['https://www.schachbund.de/share/dsb-feed.xml', 'https://perlenvombodensee.de/feed/'];
const hosts = ['www.schachbund.de', 'perlenvombodensee.de'];
const now = Date.parse('2026-12-20T12:00:00Z');
const title = 'Du kennst dich im Schach aus?';
const rss = items => '<rss version="2.0"><channel>' + items.map(([name, url, days]) =>
 `<item><title><![CDATA[${name}]]></title><link>${url}</link><pubDate>${new Date(now - days * 86_400_000).toUTCString()}</pubDate><description>Ignored content</description></item>`,
).join('') + '</channel></rss>';
const xml = [
 rss([
  [title, 'https://' + hosts[0] + '/dsb', 1],
  ['Cross-host DSB link', 'https://' + hosts[1] + '/wrong', 0],
  ['Outdated DSB news', 'https://' + hosts[0] + '/old', 121],
 ]),
 rss([
  ['  DU kennst  dich im Schach aus?  ', 'https://' + hosts[1] + '/old-quiz', 2],
  [title, 'https://' + hosts[1] + '/new-quiz', 0],
  ['Cross-host Perlen link', 'https://' + hosts[0] + '/wrong', 0],
  ...Array.from({ length: 6 }, (_, index) => ['Perlen ' + index, 'https://' + hosts[1] + '/perlen-' + index, index + 3]),
 ]),
];
const response = body => new Response(body, { status: 200 });
const read = handler => handler(null, { json: payload => payload });

test('Germany RSS keeps only verified-host links and the newest normalized title per source', async () => {
 const fetcher = async url => {
  assert.ok(feeds.includes(url));
  return response(xml[feeds.indexOf(url)]);
 };
 const result = await read(createGermanyNewsHandler({ fetcher, now: () => now }));
 assert.deepEqual(Object.keys(result), ['items', 'updatedAt', 'sourcesOk']);
 assert.equal(result.sourcesOk, 2);
 assert.equal(result.updatedAt, new Date(now).toISOString());
 assert.deepEqual(result.items.map(item => item.url), [
  'https://' + hosts[1] + '/new-quiz',
  'https://' + hosts[0] + '/dsb',
  ...Array.from({ length: 4 }, (_, index) => 'https://' + hosts[1] + '/perlen-' + index),
 ]);
 assert.deepEqual(result.items.slice(0, 2).map(item => [item.title, item.sourceId, item.source]), [
  [title, 'perlen-vom-bodensee', 'Perlen vom Bodensee'],
  [title, 'dsb', 'Deutscher Schachbund'],
 ]);
 for (const item of result.items) {
  assert.equal(item.category, 'deutschland');
  assert.equal(item.region, 'de');
  assert.deepEqual(Object.keys(item).sort(), ['category', 'publishedAt', 'region', 'shortName', 'source', 'sourceId', 'title', 'url']);
 }
});

test('one failed German source does not block the other and a good result is cached for 15 minutes', async () => {
 let clock = now;
 const calls = [];
 const fetcher = async url => {
  calls.push(url);
  if (url === feeds[1]) throw new Error('test failure');
  return response(xml[0]);
 };
 const handler = createGermanyNewsHandler({ fetcher, now: () => clock });
 const first = await read(handler);
 assert.equal(first.sourcesOk, 1);
 assert.deepEqual(first.items.map(item => item.sourceId), ['dsb']);
 clock += 15 * 60_000 - 1;
 assert.equal((await read(handler)).sourcesOk, 1);
 assert.deepEqual(calls, [...feeds, feeds[1]]);
 clock++;
 await read(handler);
 assert.equal(calls.filter(url => url === feeds[0]).length, 2);
});

test('Germany news HTTP route exists only with both server flags; no external request', async () => {
 for (const [clubs, germany, expected] of [[null, 'true', 404], ['true', null, 404], ['false', 'true', 404], ['true', 'false', 404], ['true', 'true', 200]]) {
  const script = `
   const assert = require('node:assert/strict');
   const httpFetch = globalThis.fetch;
   globalThis.fetch = async () => new Response('<rss><channel/></rss>');
   const {server, io, timeoutWatchdog} = require('./index');
   clearInterval(timeoutWatchdog);
   server.listen(0, '127.0.0.1', async () => {
    try {
     const res = await httpFetch('http://127.0.0.1:' + server.address().port + '/api/clubs-nrw/germany-news');
     assert.equal(res.status, ${expected});
     if (${expected} === 200) assert.deepEqual(Object.keys(await res.json()), ['items', 'updatedAt', 'sourcesOk']);
    } catch (error) {
     console.error(error);
     process.exitCode = 1;
    } finally { io.close(); }
   });
  `;
  const env = { ...process.env, NODE_ENV: 'test' };
  delete env.CLUBS_NRW_ENABLED;
  delete env.NRW_GERMANY_FEEDS_ENABLED;
  if (clubs !== null) env.CLUBS_NRW_ENABLED = clubs;
  if (germany !== null) env.NRW_GERMANY_FEEDS_ENABLED = germany;
  await promisify(execFile)(process.execPath, ['-e', script], { cwd: __dirname, timeout: 10_000, env });
 }
});
