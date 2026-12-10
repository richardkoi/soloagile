import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills');
const read = (name) => readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8');

test('the plugin has its ten skills, each named after its folder', () => {
  assert.deepEqual(readdirSync(SKILLS).sort(), ['away', 'catchup', 'commit', 'fleet', 'init', 'needs', 'order', 'parallel', 'retro', 'save']);
  for (const name of readdirSync(SKILLS)) {
    const [, front] = read(name).match(/^---\n([\s\S]*?)\n---\n/) ?? [];
    assert.ok(front, `${name} has frontmatter`);
    assert.match(front, new RegExp(`^name: ${name}$`, 'm'));
    assert.match(front, /^description: .{40,}$/m, `${name} says when to use it`);
  }
});

test('a skill reaches the plugin by its own folder, never a path on one machine', () => {
  for (const name of readdirSync(SKILLS)) {
    const text = read(name);
    // A command run while the skill loads isn't on Claude's PATH, so it is called by its full path.
    for (const [, run] of text.matchAll(/!`([^`]*soloagile[^`]*)`/g)) assert.match(run, /^"\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/soloagile" /, `${name}: ${run}`);
    assert.doesNotMatch(text, /(^|[\s`(])\/(home|mnt|Users)\//, `${name} names a path on one machine`);
    assert.doesNotMatch(text, /`\/(catchup|commit|save|needs|retro|pm-init)`/, `${name} names a command without the plugin's name`);
  }
});

// A command run while a skill loads is refused unless the skill's allowed-tools covers every
// part of it, and a new user has nothing else allowed. Found by the stranger test (#84).
test("every command a skill runs as it loads is in the skill's own allowed-tools", () => {
  for (const name of readdirSync(SKILLS)) {
    const text = read(name);
    const allowed = [...text.match(/^allowed-tools: (.*)$/m)[1].matchAll(/Bash\(([^)]*?):\*\)/g)].map(([, p]) => p);
    for (const [, run] of text.matchAll(/!`([^`]*)`/g)) {
      for (const part of run.replaceAll('"', '').split(/\|\||&&|\||;/).map((s) => s.trim())) {
        assert.ok(allowed.some((p) => part === p || part.startsWith(`${p} `)), `${name}: "${part}" is not in allowed-tools`);
      }
    }
  }
});

test('catchup preloads soloagile next, not the whole board (#171)', () => {
  const text = readFileSync(join(SKILLS, 'catchup', 'SKILL.md'), 'utf8');
  assert.match(text, /!`"\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/soloagile" next/);
  assert.doesNotMatch(text, /!`[^`]*soloagile" board/);
});

const fleet = () => read('fleet').replace(/\n\s*/g, ' ');
const step = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to));

test('the fleet has one Milo round: the fact-check filters it, Tobin fixes once, the tests decide (#301)', () => {
  const text = fleet();
  assert.doesNotMatch(text, /--round 2|## Round 2|Two rework rounds/, 'no second Milo round');
  const step5 = step(text, '**5. Fact-check', '**6.');
  assert.match(step5, /upheld/);
  assert.match(step5, /new Tobin[^.]*upheld findings[^.]*once/);
  assert.match(step5, /no second (Milo|review)/i);
  assert.match(step5, /step 7's checks decide/);
});

test('only 3+ point or risky cards are marked fleet, and preflight refuses smaller plain ones (#298)', () => {
  const text = fleet();
  assert.doesNotMatch(text, /lighter path/);
  assert.match(text, /3 points or more/);
  assert.match(text, /touching keys, tokens/);
  assert.match(text, /permissions or data/);
  assert.match(text, /preflight refuses[^.]*smaller[^.]*normal way \(#298\)/);
});

const AGENTS = join(SKILLS, '..', 'agents');
test('plan.md, build.md and report.md are checklists of about 20 lines, no prose or pasted output (#300)', () => {
  const text = fleet();
  assert.match(text, /build\.md and report\.md/);
  assert.match(text, /checklist of about 20 lines/);
  assert.match(text, /what changes, which files/);
  assert.match(text, /pass\/fail counts/);
  assert.match(text, /open risks/);
  assert.match(text, /no prose[^.]*no pasted test output/i);
  assert.match(step(text, '**2. Plan', '**Several'), /Write plan\.md as a checklist/);
  assert.match(step(text, '**3. Build', '**3b.'), /build\.md[^.]*checklist/);
  assert.match(step(text, '**7. Test', '**8.'), /Write report\.md as a checklist/);
  const tobin = readFileSync(join(AGENTS, 'tobin.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(tobin, /Write build\.md as a checklist/);
  assert.match(tobin, /about 20 lines/);
  assert.match(tobin, /pass\/fail counts/);
  assert.match(tobin, /no pasted test output/);
  const cora = readFileSync(join(AGENTS, 'cora.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(cora, /design\.md[^.]*about 20 lines/);
});

test('the fleet skill is shorter than before #300 (1945 words)', () => {
  assert.ok(read('fleet').split(/\s+/).filter(Boolean).length < 1900);
});

test('Tobin commits as soon as his new tests pass, before the full checks and build.md (#283)', () => {
  const tobin = readFileSync(join(AGENTS, 'tobin.md'), 'utf8');
  assert.match(tobin, /Commit on `card-<n>`/);
  assert.match(tobin, /soon as the new tests pass/);
  assert.match(tobin, /before the full checks/);
  assert.ok(tobin.indexOf('as soon as the new tests pass') < tobin.indexOf('Write build.md'));
  assert.match(read('fleet'), /soon as his new tests pass/);
  assert.match(read('fleet'), /\(#283\)/);
});

test('plan.md is a checklist of 20 lines at most, without restating the card (#307)', () => {
  const plan = step(read('fleet'), '**2. Plan', '**Several');
  assert.match(plan, /checklist of 20\s+lines at most \(#307\)/);
  assert.match(plan, /No background/);
  assert.match(plan, /no restating the card/);
  assert.match(plan, /no code/);
  assert.match(plan, /## Files to change/);
});

test('the fleet skill runs in an inner claude -p session; the outer one starts soloagile fleet run and relays its summary (#299)', () => {
  const raw = read('fleet');
  // printenv, not ${…:-…} or $VAR: Claude Code hands those back unrun instead of preloading them
  assert.match(raw, /!`printenv SOLOAGILE_FLEET_INNER \|\| echo outer`/);
  const text = fleet();
  assert.match(text, /Session says `outer`/);
  assert.match(text, /don't run the steps here/);
  assert.match(text, /`soloagile fleet run <n>`/);
  assert.match(text, /`run_in_background: true`/);
  assert.match(text, /time guess/);
  assert.match(text, /relay its summary/);
  assert.match(text, /Only an inner session/);
  assert.match(text, /Session says `1`/);
  assert.ok(raw.indexOf('**Outer or inner session**') < raw.indexOf('**1. Preflight'), 'before the steps');
});

const away = () => read('away').replace(/\n\s*/g, ' ');

test('away weighs Up next against the time away and offers Ideas to move up when under half (#328)', () => {
  const raw = read('away');
  assert.match(raw, /!`"\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/soloagile" guess --batch/);
  const ask = step(away(), '**1. Ask', '**2.');
  assert.match(ask, /the user will be gone/);
  assert.match(ask, /what they said/);
  assert.match(ask, /else take 8 hours/);
  assert.match(ask, /under half the time away/);
  assert.match(ask, /Ideas cards to move up/);
  assert.match(ask, /Ideas cards that have/);
  assert.match(ask, /a done when/);
  assert.match(ask, /`soloagile card move <n> next`/);
  assert.match(step(away(), '**2.', '**3.'), /against the time away/);
});

test('away ends on "saved, type /clear now", not another save (#331)', () => {
  const end = away().slice(away().indexOf('**4. Stop'));
  assert.match(end, /End on this line/);
  assert.match(end, /Saved\. Type \/clear now/);
  assert.match(end, /no need to save again/);
  assert.ok(end.indexOf('/soloagile:save') < end.indexOf('Type /clear'), 'after the save');
});

test('parallel helpers add no new package unless the card names it; one that would is parked while the run goes on (#314)', () => {
  const text = read('parallel').replace(/\n\s*/g, ' ');
  const brief = step(text, '**3. Start', '**4.');
  assert.match(brief, /a dependency the project doesn't have/);
  assert.match(brief, /only when the card names it/);
  assert.match(brief, /the helper stops before adding it/);
  assert.match(brief, /reports the package/);
  assert.match(brief, /Needs your decision/);
  assert.match(brief, /"add <package> for <what>\?"/);
  assert.match(brief, /go on with the others/);
});

test("parallel helpers run on a model that fits the card's size, said in the plan line (#316)", () => {
  const text = read('parallel').replace(/\n\s*/g, ' ');
  const choose = step(text, '**1. Choose', '**2.');
  assert.match(choose, /a 1 or 2 point card's/);
  assert.match(choose, /Sonnet \(`model: "sonnet"`\)/);
  assert.match(choose, /a 3\+ point or risky card's/);
  assert.match(choose, /Opus \(`model: "opus"`\)/);
  assert.match(choose, /which cards go together/);
  assert.match(choose, /each helper's model/);
  assert.match(step(text, '**3. Start', '**4.'), /the model chosen in step 1/);
});

test('when Up next runs dry, away readies the next planning session as notes, builds nothing more, and still stops at the usage stop (#329)', () => {
  const dry = step(away(), '**When Up next runs dry**', '**4. Stop');
  assert.match(dry, /with usage left/);
  assert.match(dry, /time before the user is back/);
  assert.match(dry, /Build nothing more/);
  assert.match(dry, /notes for the user to approve/);
  assert.match(dry, /each waiting card of 3 points/);
  assert.match(dry, /no chosen approach/);
  assert.match(dry, /its options as notes/);
  assert.match(dry, /a picture of each/);
  assert.match(dry, /\(`soloagile design`\)/);
  assert.match(dry, /each Ideas card without/);
  assert.match(dry, /gets drafts/);
  assert.match(dry, /"draft done when: …"/);
  assert.match(dry, /stop at its stop/);
  assert.match(step(away(), '**4. Stop', 'Finish with'), /the planning notes are done/);
});

// #317: what away must keep through any rewrite of the skills.
test('away still asks every question first, builds Up next unattended, parks what needs the user, stops at the usage stop and saves (#317)', () => {
  const text = away();
  const ask = step(text, '**1. Ask', '**2.');
  assert.match(ask, /Ask everything now/);
  assert.match(ask, /while the user is still here/);
  assert.match(ask, /before any building/);
  for (const kind of ['every Needs your decision card', 'every Needs your look card', 'the design of every Up next card of 3 points or more']) assert.match(ask, new RegExp(kind));
  assert.match(step(text, '**2.', '**3.'), /Then work without asking anything more/);
  const build = step(text, '**3. Build', '**When Up next runs dry**');
  assert.match(build, /Build Up next in order/);
  assert.match(build, /one card at a time/);
  assert.match(build, /Skip a card that needs/);
  assert.match(build, /It waits in Needs your decision/);
  assert.match(build, /fails its checks twice/);
  assert.match(build, /bigger than its points/);
  assert.match(build, /go on to the next/);
  assert.match(build, /Between cards, run `soloagile usage`/);
  assert.match(build, /It exits 3/);
  assert.match(build, /has reached its stop/);
  const stop = step(text, '**4. Stop', 'Finish with');
  assert.match(stop, /when `soloagile usage` says stop/);
  assert.match(stop, /Finish the card in hand first/);
  assert.match(stop, /the save skill \(`\/soloagile:save`\)/);
});

test('no skill or rule leans on boosters: no ALL-CAPS MUST, NEVER, ALWAYS, IMPORTANT or CRITICAL (#317)', () => {
  const rules = readFileSync(join(SKILLS, '..', 'rules.md'), 'utf8');
  for (const [name, text] of [['rules.md', rules], ...readdirSync(SKILLS).map((s) => [s, read(s)])]) {
    assert.doesNotMatch(text, /\b(MUST|NEVER|ALWAYS|IMPORTANT|CRITICAL)\b/, name);
    assert.doesNotMatch(text, /\*\*(Always|Never|Must)\b/, `${name}: a bold always/never/must`);
  }
});

test('the build and parallel helpers add a test for each still works: line (#320)', () => {
  const rules = readFileSync(join(SKILLS, '..', 'rules.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(rules, /`still works:` lines/);
  assert.match(rules, /`card add --still-works/);
  assert.match(rules, /adds a test for each/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /Each `still works:` line/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /`card add --still-works/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /gets a test/);
  assert.match(step(read('parallel').replace(/\n\s*/g, ' '), '**3. Start', '**4.'), /a test for each "done when"/);
  assert.match(step(read('parallel').replace(/\n\s*/g, ' '), '**3. Start', '**4.'), /each `still works:` line/);
  assert.match(step(read('parallel').replace(/\n\s*/g, ' '), '**3. Start', '**4.'), /\(#320\)/);
});

test('facts from docs or research are tagged [verify] and checked before the build, the result noted on the card (#321)', () => {
  const rules = readFileSync(join(SKILLS, '..', 'rules.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(rules, /A fact from docs or research/);
  assert.match(rules, /tagged `\[verify\]`/);
  assert.match(rules, /before writing code/);
  assert.match(rules, /notes the result on the card/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /tagged `\[verify\]`/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /before writing code/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /notes the result on the card/);
});

test('two strikes: after two failed fixes, stop, note the lesson, suggest /clear; an away run parks the card and goes on (#322)', () => {
  const rules = readFileSync(join(SKILLS, '..', 'rules.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(rules, /after two failed fixes/);
  assert.match(rules, /note the lesson on the card/);
  assert.match(rules, /suggest `\/clear`/);
  assert.match(rules, /In an away run, park/);
  assert.match(rules, /go on to the next/);
  assert.match(readFileSync(join(SKILLS, '..', 'digest.md'), 'utf8'), /Two strikes: after two failed fixes/);
  assert.match(away(), /fails its checks twice/);
  assert.match(away(), /go on to the next/);
});

test('the retro offers a clean-up card when none ran in the last three milestones (#325)', () => {
  const draft = step(read('retro').replace(/\n\s*/g, ' '), '**Draft**', '**Ask**');
  assert.match(draft, /none of the last three milestones/);
  assert.match(draft, /a clean-up card/);
  assert.match(draft, /duplicated or dead code/);
  assert.match(draft, /no change in behaviour/);
});

test('moves, renames and reformatting commit apart from behaviour changes, in the rules and the commit skill (#326)', () => {
  const rules = readFileSync(join(SKILLS, '..', 'rules.md'), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(rules, /Moves, renames and reformatting/);
  assert.match(rules, /a commit of their own/);
  assert.match(read('commit').replace(/\n\s*/g, ' '), /Moves, renames and reformatting/);
  assert.match(read('commit').replace(/\n\s*/g, ' '), /make two commits/);
  assert.match(read('commit').replace(/\n\s*/g, ' '), /the tidy-up first/);
});
