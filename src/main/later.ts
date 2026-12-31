// When a plan that is used up is good again. Every agent says it in its own words ("try again at 11:35 PM", "resets 3pm",
// "after 2h14m"), and Rout can wait for it better than a person.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIMIT = /usage limit|limit (?:reached|exceeded)|(?:hit|reached|exceeded|exhausted) (?:your|the|its)[\w\s-]*(?:limit|quota|capacity|credits)|quota (?:will reset|exceeded|exhausted)|out of (?:credits|quota|usage)|rate limit/i;

/** The moment it goes on, or null when this isn't about a used-up plan or doesn't say. */
export function backAt(message: string, now = Date.now()): number | null {
  if (!LIMIT.test(message)) {
    return null;
  }
  const wait = /\b(?:in|after)\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b[\s,]*(?:and\s+)?)+|(?:\d+d)?(?:\d+h)?(?:\d+m)?(?:\d+s)?(?=\W|$))/i.exec(message)?.[1];
  if (wait) {
    const each: Record<string, number> = { d: 86_400, h: 3600, m: 60, s: 1 };
    const seconds = [...wait.matchAll(/(\d+)\s*([dhms])/gi)].reduce((sum, [, count, unit]) => sum + Number(count) * each[unit.toLowerCase()], 0);
    if (seconds) {
      return now + seconds * 1000;
    }
  }
  const clock = /\b(?:at|resets?|until)\s+(?:on\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(message);
  if (!clock) {
    return null;
  }
  const [, month, day, year, hour, minute, half] = clock;
  if (!half && !minute) {
    return null;
  }
  const hours = (Number(hour) % 12) + (half?.toLowerCase() === 'pm' ? 12 : 0);
  const at = new Date(now);
  at.setHours(half ? hours : Number(hour), Number(minute ?? 0), 0, 0);
  const named = month ? MONTHS.indexOf(month.toLowerCase()) : -1;
  if (named >= 0) {
    at.setFullYear(year ? Number(year) : at.getFullYear(), named, Number(day));
    if (!year && at.getTime() < now - 86_400_000) {
      at.setFullYear(at.getFullYear() + 1);
    }
  } else if (at.getTime() < now - 60_000) {
    // A time that is over is tomorrow's.
    at.setDate(at.getDate() + 1);
  }
  return at.getTime();
}
