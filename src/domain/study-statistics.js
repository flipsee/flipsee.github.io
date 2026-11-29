/** Padded, sortable local YYYY-MM-DD key; distinct from legacy session localDay(). */
export function calendarDay(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Local midnight offset by calendar days, not fixed 24-hour intervals (DST-safe). */
export function shiftedDay(timestamp, offset) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

/** Period totals/retention plus all-time streaks; period=0 selects all recorded days. */
export function studySummary(daily, now = Date.now(), period = 30) {
  const today = calendarDay(now);
  const start = period ? calendarDay(shiftedDay(now, 1 - period)) : '';
  const recorded = daily.filter(day => day.day <= today);
  const selected = recorded.filter(day => day.day >= start);
  const totals = selected.reduce((sum, day) => ({ total: sum.total + day.total, good: sum.good + day.good,
    okay: sum.okay + day.okay, again: sum.again + day.again, repeatTotal: sum.repeatTotal + day.repeatTotal,
    repeatGood: sum.repeatGood + day.repeatGood }), { total: 0, good: 0, okay: 0, again: 0, repeatTotal: 0, repeatGood: 0 });
  const active = new Set(recorded.filter(day => day.total > 0).map(day => day.day));
  let currentStreak = 0;
  let offset = active.has(today) ? 0 : -1;
  while (active.has(calendarDay(shiftedDay(now, offset)))) { currentStreak++; offset--; }
  let longestStreak = 0; let run = 0; let previous;
  for (const day of [...active].sort()) {
    const date = new Date(`${day}T12:00:00`);
    run = previous === calendarDay(shiftedDay(date.getTime(), -1)) ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run); previous = day;
  }
  return { ...totals, retention: totals.repeatTotal ? totals.repeatGood / totals.repeatTotal : null,
    today: recorded.find(day => day.day === today)?.total || 0, currentStreak, longestStreak };
}

/** Fill missing activity dates with zeros for a fixed-size trailing-day display. */
export function studyActivity(daily, now = Date.now(), count = 14) {
  const byDay = new Map(daily.map(day => [day.day, day]));
  return Array.from({ length: count }, (_, index) => {
    const day = calendarDay(shiftedDay(now, index - count + 1));
    return byDay.get(day) || { day, total: 0, good: 0, okay: 0, again: 0 };
  });
}

/** Bucket current schedules only; no prediction of later ratings or daily-limit effects. */
export function upcomingWorkload(decks, now = Date.now(), count = 14) {
  const days = Array.from({ length: count }, (_, index) => ({ day: calendarDay(shiftedDay(now, index)), count: 0 }));
  const byDay = new Map(days.map(day => [day.day, day]));
  const todayStart = shiftedDay(now, 0); const tomorrowStart = shiftedDay(now, 1);
  let dueNow = 0; let newCards = 0; let overdue = 0; let laterToday = 0;
  for (const deck of decks) for (const card of deck.cards) {
    const dueAt = card.review?.dueAt ?? now;
    if (!card.review) newCards++;
    if (dueAt <= now) dueNow++;
    else if (dueAt < tomorrowStart) laterToday++;
    if (card.review && dueAt < todayStart) overdue++;
    const bucket = byDay.get(calendarDay(dueAt <= now ? now : dueAt));
    if (bucket) bucket.count++;
  }
  return { days, dueNow, newCards, overdue, laterToday };
}
