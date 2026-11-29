import test from 'node:test';
import assert from 'node:assert/strict';
import { timestampToDate, dateToTimestamp, dateInputValue, timestampDetails, unixSeconds } from '../src/modules/utilities/timestamp.js';

test('Unix conversion uses explicit units and preserves negative and fractional seconds', () => {
  assert.equal(timestampToDate('0').toISOString(), '1970-01-01T00:00:00.000Z');
  assert.equal(timestampToDate('1700000000').toISOString(), '2023-11-14T22:13:20.000Z');
  assert.equal(timestampToDate('1700000000000', 'milliseconds').toISOString(), '2023-11-14T22:13:20.000Z');
  for (const time of ['-0.001', '-1.234', '1.001', '8639999999999.999', '-8640000000000']) {
    assert.equal(unixSeconds(timestampToDate(time)), time);
  }
  for (const value of ['', 'abc', 'Infinity', '1e9', '1.0001', '8640000000001']) assert.throws(() => timestampToDate(value));
  assert.throws(() => timestampToDate('1.1', 'milliseconds'), /millisecond/);
});

test('date inputs enforce UTC/local choice and reject normalized invalid calendar dates', () => {
  assert.equal(dateToTimestamp('2024-02-29T23:59:59.123').toISOString(), '2024-02-29T23:59:59.123Z');
  assert.equal(dateToTimestamp('0099-01-01T00:00').getUTCFullYear(), 99);
  for (const input of ['2023-02-29T00:00', '2024-04-31T12:00', '2024-13-01T00:00', '2024-01-01T24:00', '2024-01-01', '2024-01-01T00:00Z']) {
    assert.throws(() => dateToTimestamp(input));
  }
  const date = dateToTimestamp('2026-11-24T12:34:56.007', 'local');
  assert.equal(date.getHours(), 12);
  assert.equal(dateInputValue(date, 'local'), '2026-11-24T12:34:56.007');
  assert.match(timestampDetails(date), /Unix seconds: .*\nUnix milliseconds: .*\nUTC: .*Z\nLocal \(/);
});

test('local dates reject missing DST hours and choose the earlier repeated hour', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    assert.throws(() => dateToTimestamp('2026-03-08T02:30', 'local'), /does not exist/);
    assert.equal(dateToTimestamp('2026-11-01T01:30', 'local').toISOString(), '2026-11-01T05:30:00.000Z');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
