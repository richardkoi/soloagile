// The one flag reader every command uses (#346, the user's pick a: Node's own util.parseArgs).
// spec names each flag and its kind: 'boolean', 'string', or 'strings' for one that may
// repeat; ':x' adds a one-letter short form, as 'string:m' for -m. It reads leniently, so
// each command keeps its own words for a mistake: unknown lists flags it doesn't know and
// missing the string flags given with nothing after them. order keeps the known flags as
// typed, for a command whose steps run in order (shots' --click, --type, --press).
import { parseArgs } from 'node:util';

export function readFlags(args, spec = {}) {
  const options = {};
  for (const [name, kind] of Object.entries(spec)) {
    const [type, short] = kind.split(':');
    options[name] = { type: type === 'strings' ? 'string' : type, ...(type === 'strings' && { multiple: true }), ...(short && { short }) };
  }
  const { values, positionals, tokens } = parseArgs({ args, options, allowPositionals: true, strict: false, tokens: true });
  const unknown = [];
  const missing = [];
  const order = [];
  for (const t of tokens) {
    if (t.kind !== 'option') continue;
    if (!options[t.name]) unknown.push(t.rawName);
    else if (options[t.name].type === 'string' && t.value === undefined) missing.push(t.rawName);
    else order.push({ name: t.name, value: t.value });
  }
  // A string flag given bare reads as true in lenient mode: it is in missing, not a value.
  for (const [name, o] of Object.entries(options)) {
    if (o.type !== 'string') continue;
    if (o.multiple) values[name] = (values[name] ?? []).filter((v) => typeof v === 'string');
    else if (typeof values[name] !== 'string') delete values[name];
  }
  return { values, positionals, unknown, missing, order };
}
