import test from 'node:test';
import assert from 'node:assert/strict';
import {groupNewsByBerlinDate} from '../src/components/nrw/newsData.ts';

const groups = (now, dates) => groupNewsByBerlinDate(dates.map((publishedAt, title) => ({title, publishedAt})), Date.parse(now))
 .map(({label, items}) => [label, items.map(item => item.title)]);

test('NRW v3 groups across Berlin midnight without changing order within a group', () => {
 assert.deepEqual(groups('2026-12-20T23:30:00Z', [
  '2026-12-20T23:01:00Z', '2026-12-20T23:00:00Z', '2026-12-20T22:59:59Z',
  '2026-12-14T23:00:00Z', '2026-12-14T22:59:59Z', null,
 ]), [['Heute', [0, 1]], ['Diese Woche', [2, 3]], ['Früher', [4, 5]]]);
});

test('NRW v3 counts Berlin calendar days across DST and omits empty groups', () => {
 assert.deepEqual(groups('2026-10-29T23:05:00Z', [
  '2026-10-23T22:00:00Z', '2026-10-23T21:59:59Z',
 ]), [['Diese Woche', [0]], ['Früher', [1]]]);
 assert.deepEqual(groups('2026-10-29T23:05:00Z', []), []);
 assert.deepEqual(groups('2026-10-29T23:05:00Z', ['2026-10-29T23:06:00Z']), [['Früher', [0]]]);
});
