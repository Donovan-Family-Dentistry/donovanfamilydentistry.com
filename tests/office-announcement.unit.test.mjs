import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnnouncementSchedule } from '../src/utils/office-announcement.mjs';

test('supports an untimed notice or an end-only office notice', () => {
  assert.deepEqual(parseAnnouncementSchedule({}), { startsAt: null, endsAt: null });
  assert.deepEqual(parseAnnouncementSchedule({ startsAtEastern: ' ', endsAtEastern: '2027-01-03 00:00' }), {
    startsAt: null, endsAt: Date.parse('2027-01-03T05:00:00Z')
  });
});

test('resolves actual Eastern wall time rather than viewer or build-machine time', () => {
  assert.deepEqual(parseAnnouncementSchedule({
    startsAtEastern: '2027-06-03 09:00',
    endsAtEastern: '2027-06-03 13:00'
  }), { startsAt: Date.parse('2027-06-03T13:00:00Z'), endsAt: Date.parse('2027-06-03T17:00:00Z') });
  assert.equal(parseAnnouncementSchedule({ endsAtEastern: '2026-12-31 13:00' }).endsAt, Date.parse('2026-12-31T18:00:00Z'));
});

test('fails closed for bad dates or invalid/repeated daylight-saving minutes', () => {
  for (const bad of ['2027-02-29 12:00', '2027-02-31 09:30', '2027-01-01 24:00',
    '2027-01-01T12:00Z', '2027-03-14 02:30', '2027-11-07 01:30', '2030-00-01 10:45', false, 42]) {
    assert.throws(() => parseAnnouncementSchedule({ endsAtEastern: bad }), /Announcement end/);
  }
  assert.equal(parseAnnouncementSchedule({ endsAtEastern: '2028-02-29 12:00' }).endsAt, Date.parse('2028-02-29T17:00:00Z'));
});

test('requires an expiration when a start is specified, and a positive window', () => {
  assert.throws(() => parseAnnouncementSchedule({ startsAtEastern: '2027-01-01 09:00' }), /end is required/);
  for (const end of ['2027-01-01 09:00', '2026-12-31 13:00']) {
    assert.throws(() => parseAnnouncementSchedule({ startsAtEastern: '2027-01-01 09:00', endsAtEastern: end }), /after start/);
  }
});
