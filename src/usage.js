// soloagile usage: how much of the Claude usage is spent, for away mode (#139), so a long
// run stops before the week, or the 5 hours (#157), runs out. Nothing is known without a
// usage address: a person who runs a usage service names it once in ~/.soloagile/settings.json:
//   usageUrl    an address that answers with JSON, such as "http://127.0.0.1:8787/budget"
//   usagePath   where the week's percentage sits in that JSON, dotted: "windows.seven_day.used_pct"
//   usagePaths  several to watch, name to dotted path, used instead of usagePath:
//               { "week": "windows.seven_day.used_pct", "5 hours": "windows.five_hour.used_pct" }
//   usageResets optional, each window's minutes until it resets, name to dotted path:
//               { "week": "windows.seven_day.minutes_to_reset", "5 hours": "windows.five_hour.minutes_to_reset" }
//               so a fleet run's cost (#271) knows when a window reset during the run
//   usageStop   the percentage to stop at, for each of them; 98 unless set
// The address is shown with any login (user:pass@), query string and #fragment masked, since
// what is said can be saved under pm/runs/ and printed in a run's report.
import { readSettings } from './settings.js';

const dig = (json, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), json);

// "http://me:pw@host/budget?token=x" → "http://***@host/budget?…"; "…/budget#key" → "…/budget#…"
export const maskUrl = (url) => String(url).replace(/^([a-z][\w+.-]*:\/\/)[^/?#]*@/i, '$1***@').replace(/[?#].*$/s, (m) => `${m[0]}…`);

// Any login inside free text, such as a fetch error naming the address with a trailing slash.
const maskLogins = (text) => String(text).replace(/([a-z][\w+.-]*:\/\/)[^\s/?#@]*@/gi, '$1***@');

// { pct, pcts, stop, said, resets, unread }: pct is the highest of them, pcts each by name, and
// stop is true once any of them has reached the stop. unread is true when an address is set
// but gave no number (it failed, or had none at its paths): `soloagile usage` then exits 4, and
// away stops after two in a row, rather than running on with no 98% stop (#336). resets, only with usageResets set, is each
// window's minutes until it resets.
export async function readUsage(settings = readSettings(), get = fetch) {
  const limit = settings.usageStop ?? 98;
  const paths = settings.usagePaths ?? { week: settings.usagePath ?? 'used_pct' };
  if (!settings.usageUrl) return { pct: null, stop: false, said: 'no usage address set (usageUrl in ~/.soloagile/settings.json), so the week is not checked' };
  let json;
  try {
    const res = await get(settings.usageUrl, { signal: AbortSignal.timeout(5000) });
    json = await res.json();
  } catch (err) {
    const shown = maskUrl(settings.usageUrl);
    return { pct: null, stop: false, unread: true, said: `couldn't read ${shown}: ${maskLogins(String(err.message).split(settings.usageUrl).join(shown))}` };
  }
  const pcts = {};
  const missing = [];
  for (const [name, path] of Object.entries(paths)) {
    const pct = Number(dig(json, path));
    if (Number.isFinite(pct)) pcts[name] = pct;
    else missing.push(path);
  }
  const names = Object.keys(pcts);
  const noNumber = missing.length ? `${maskUrl(settings.usageUrl)} gave no number at ${missing.join(', ')}` : '';
  // An address that answers with no number at all is as good as unread (#336).
  if (!names.length) return { pct: null, stop: false, unread: true, said: noNumber };
  // "the week is 51% used, the 5 hours 77%"
  const told = names.map((n, i) => (i ? `the ${n} ${pcts[n]}%` : `the ${n} is ${pcts[n]}% used`)).join(', ');
  const past = names.filter((n) => pcts[n] >= limit);
  const stop = past.length > 0;
  const then = stop
    ? `${past.map((n) => `the ${n}`).join(' and ')} ${past.length > 1 ? 'are' : 'is'} past the ${limit}% stop, so stop after the card in hand`
    : `away mode stops at ${limit}%`;
  const pct = Math.max(...Object.values(pcts));
  const out = { pct, pcts, stop, said: `${told}; ${then}${noNumber ? `; ${noNumber}` : ''}` };
  if (settings.usageResets) {
    out.resets = {};
    for (const [name, path] of Object.entries(settings.usageResets)) {
      // Only a real number of minutes ahead: null, "", 0 or a negative would put the reset at the start.
      const min = dig(json, path);
      if (typeof min === 'number' && Number.isFinite(min) && min > 0) out.resets[name] = min;
    }
  }
  return out;
}
