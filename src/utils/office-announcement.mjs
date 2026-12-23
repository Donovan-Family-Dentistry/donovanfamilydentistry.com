const eastern = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

// These are wall-clock dates for the office, not the editor's or visitor's time zone.
function readEasternMinute(value, name) {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return null;
  const raw = typeof value === 'string' ? value.trim() : '';
  const parts = /^(20[1-9]\d)-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(raw);
  if (!parts) throw new Error(`Announcement ${name} must use YYYY-MM-DD HH:mm (Eastern Time, 2010–2099).`);
  const [, year, month, day, hour, minute] = parts.map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute);
  // Modern Eastern civil time is UTC-04 or UTC-05. Round-trip each possibility:
  // invalid calendar dates and nonexistent/repeated DST minutes are refused.
  const instants = [4, 5].map((offset) => wallClock + offset * 3_600_000).filter((instant) => {
    const fields = Object.fromEntries(eastern.formatToParts(instant).map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute}` === raw;
  });
  if (instants.length !== 1) throw new Error(`Announcement ${name} must be one real, unambiguous Eastern time. Avoid the DST changeover hour.`);
  return instants[0];
}

export function parseAnnouncementSchedule(announcement) {
  const startsAt = readEasternMinute(announcement?.startsAtEastern, 'start');
  const endsAt = readEasternMinute(announcement?.endsAtEastern, 'end');
  if (startsAt !== null && endsAt === null) throw new Error('Announcement end is required when a start is set.');
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt) throw new Error('Announcement end must be after start.');
  return { startsAt, endsAt };
}
