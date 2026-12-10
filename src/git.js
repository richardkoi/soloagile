// The one git helper (#346, Fable's finding 14): git(dir, ...args) runs git in dir and
// gives spawnSync's result; gitOut(dir, ...args) gives its trimmed output, and throws with
// git's own words when it fails, for code that can't go on without the answer.
import { spawnSync } from 'node:child_process';

export const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

export function gitOut(dir, ...args) {
  const r = git(dir, ...args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr ?? '').trim()}`);
  return r.stdout.trim();
}
