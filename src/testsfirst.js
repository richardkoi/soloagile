// Parallel helpers write their tests first (#309). Each helper's first commit on its branch is
// "tests: #<n> …", holding only test files, written to fail before the code exists. Before
// the merge, `soloagile tests-first <branch>` checks that the commit is there and that no test
// file changed after it, so the code was made to pass the tests, not the tests the code. A
// card can say why a test had to change in a "tests changed: …" line, and then it passes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOut } from './git.js';

// A test file by its path: a test(s)/spec/__tests__ folder, a .test./.spec./_test./test_ name,
// or a folder the project names, counted from the repo's root (#380).
export const isTestFile = (path, folders = []) =>
  /(^|\/)(tests?|spec|__tests__)\//.test(path) || /\.(test|spec)\.[a-z]+$/.test(path) || /(^|\/)test_[^/]+\.py$/.test(path) || /_test\.(py|go)$/.test(path)
  || folders.some((f) => path.startsWith(`${f}/`));

// "testFolders" in the project's pm/settings.json. Read from the checkout, not the branch, so a
// branch can't name its own code as tests. A missing or broken file names none. An entry such
// as '', '.', '/' or '..' can't match everything: no path from git starts with it and a slash.
function testFolders(repo) {
  try {
    const named = JSON.parse(readFileSync(join(repo, 'pm', 'settings.json'), 'utf8')).testFolders;
    if (!Array.isArray(named)) return [];
    return named.filter((f) => typeof f === 'string').map((f) => f.replace(/^(\.\/)+/, '').replace(/\/+$/, ''));
  } catch {
    return [];
  }
}

const lines = (s) => s.split('\n').filter(Boolean);

// { ok, says, changed }: changed lists the test files edited after the tests commit.
export function testsFirst(repo, branch, { base = 'HEAD', card = null, why = null } = {}) {
  const from = gitOut(repo, 'merge-base', base, branch);
  // Oldest first: [sha, subject].
  const commits = lines(gitOut(repo, 'log', '--reverse', '--format=%H %s', `${from}..${branch}`)).map((l) => [l.slice(0, 40), l.slice(41)]);
  if (!commits.length) return { ok: false, says: `${branch} has no commits of its own`, changed: [] };
  const [first, subject] = commits[0];
  const tag = card ? `tests: #${card}` : 'tests:';
  if (!subject.startsWith(tag)) return { ok: false, says: `${branch}'s first commit isn't "${tag} …": the tests weren't committed first`, changed: [] };
  const folders = testFolders(repo);
  const isTest = (f) => isTestFile(f, folders);
  const inFirst = lines(gitOut(repo, 'diff', '--name-only', from, first));
  const notTests = inFirst.filter((f) => !isTest(f));
  if (notTests.length) return { ok: false, says: `the tests commit also changes code: ${notTests.join(', ')}`, changed: [] };
  if (!inFirst.length) return { ok: false, says: 'the tests commit has no test files', changed: [] };
  const changed = lines(gitOut(repo, 'diff', '--name-only', first, branch)).filter(isTest);
  if (!changed.length) return { ok: true, says: `${branch}: tests first (${inFirst.length} file${inFirst.length === 1 ? '' : 's'}), unchanged since`, changed };
  if (why) return { ok: true, says: `${branch}: tests changed after the tests commit (${changed.join(', ')}), and the card says why: ${why}`, changed };
  return { ok: false, says: `${branch} changed tests after its tests commit: ${changed.join(', ')}; the card has no "tests changed:" line saying why`, changed };
}
