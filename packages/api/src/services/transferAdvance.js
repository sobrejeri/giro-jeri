const pattern = /^([01][0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9](?:[.][0-9]{1,6})?)?$/;

// Interpret the calendar fields in Fortaleza (UTC−03), without Date's
// rollover of invalid dates or timezone differences between browsers/servers.
export function transferDepartureMs(date, time) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || typeof time !== 'string' || !pattern.test(time)) return null;
  const withoutOffset = Date.parse(`${date}T${time.slice(0,5)}:00Z`);
  if (!Number.isFinite(withoutOffset) || new Date(withoutOffset).toISOString().slice(0,10) !== date) return null;
  return withoutOffset + 3 * 60 * 60 * 1000;
}
