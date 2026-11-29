const MAX_TIME = 8640000000000000;

export function timestampToDate(value, unit = 'seconds') {
  if (!['seconds', 'milliseconds'].includes(unit)) throw new Error('Choose seconds or milliseconds.');
  if (!/^-?\d+(?:\.\d+)?$/.test(value.trim())) throw new Error('Enter a numeric Unix timestamp; choose seconds or milliseconds explicitly.');
  const [whole, fraction = ''] = value.trim().replace(/^-/, '').split('.');
  const precision = unit === 'seconds' ? 3 : 0;
  if (fraction.replace(/0+$/, '').length > precision || whole.length > 20) {
    throw new Error('Enter a timestamp within the supported date range, with precision no smaller than one millisecond.');
  }
  const milliseconds = (BigInt(whole) * (unit === 'seconds' ? 1000n : 1n) + BigInt(fraction.slice(0, precision).padEnd(precision, '0') || '0')) * (value.trim().startsWith('-') ? -1n : 1n);
  if (milliseconds < -BigInt(MAX_TIME) || milliseconds > BigInt(MAX_TIME)) throw new Error('Enter a timestamp within the supported date range.');
  return new Date(Number(milliseconds));
}

/** Parse a wall-clock value explicitly as UTC or the browser's local timezone. */
export function dateToTimestamp(value, zone = 'utc') {
  if (!['utc', 'local'].includes(zone)) throw new Error('Choose UTC or browser local time.');
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (!parts) throw new Error('Enter a date and time in YYYY-MM-DDTHH:mm:ss format.');
  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = parts;
  const expected = [Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), Number(fraction.padEnd(3, '0'))];
  const date = new Date(0);
  if (zone === 'utc') { date.setUTCFullYear(...expected.slice(0, 3)); date.setUTCHours(...expected.slice(3)); }
  else { date.setFullYear(...expected.slice(0, 3)); date.setHours(...expected.slice(3)); }
  const prefix = zone === 'utc' ? 'getUTC' : 'get';
  const actual = ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'].map(key => date[prefix + key]());
  if (actual.some((part, index) => part !== expected[index])) throw new Error('This date/time does not exist. Check the calendar date and any daylight-saving change.');
  return date;
}

export function dateInputValue(date, zone = 'utc') {
  const prefix = zone === 'utc' ? 'getUTC' : 'get';
  const read = key => String(date[prefix + key]()).padStart(2, '0');
  return `${read('FullYear').padStart(4, '0')}-${String(date[prefix + 'Month']() + 1).padStart(2, '0')}-${read('Date')}T${read('Hours')}:${read('Minutes')}:${read('Seconds')}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

export function timestampDetails(date) {
  if (!Number.isFinite(date.getTime())) throw new Error('Enter a supported date.');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'browser local timezone';
  return `Unix seconds: ${unixSeconds(date)}\nUnix milliseconds: ${date.getTime()}\nUTC: ${date.toISOString()}\nLocal (${zone}): ${date.toString()}`;
}

export function unixSeconds(date) {
  const time = BigInt(date.getTime()); const absolute = time < 0n ? -time : time;
  const fraction = String(absolute % 1000n).padStart(3, '0').replace(/0+$/, '');
  return `${time < 0n ? '-' : ''}${absolute / 1000n}${fraction ? '.' + fraction : ''}`;
}
