// Moves a checkout of the old layout (client/, server/, shared/, games/) to apps/ and packages/, imports included.
// Used by merge-old-branch.sh; running it on a checkout that has already moved changes nothing.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';

const MOVES = [
  [/^client\/(avatar|clock|gestures|pixel-art|sprites)(?=\.|$)/, 'packages/engine/client/$1'],
  [/^client(?=\/|$)/, 'apps/web/src'],
  [/^public(?=\/|$)/, 'apps/web/public'],
  [/^(index\.html|vite\.config)(?=\.|$)/, 'apps/web/$1'],
  [/^server\/runtime(?=\.|$)/, 'packages/engine/runtime'],
  [/^server(?=\/|$)/, 'apps/api/src'],
  [/^worker(?=\/|$)/, 'apps/api/worker'],
  [/^wrangler\.jsonc$/, 'apps/api/wrangler.jsonc'],
  [/^shared\/(avatar|sprites|game-sdk|testing)(?=[./]|$)/, 'packages/engine/$1'],
  [/^shared(?=\/|$)/, 'packages/shared'],
  [/^games(?=\/|$)/, 'packages/games'],
];
const moved = (path) => {
  const rule = MOVES.find(([from]) => from.test(path));
  return rule ? path.replace(...rule) : path;
};

// Relative paths in imports, import.meta.glob, vi.mock, CSS url() and Markdown links.
const REFERENCE = /((?:from|import|import\(|mock\(|glob(?:<[^>]*>)?\(|url\()\s*['"]?|\]\()(\.\.?(?:\/[^'")\s#?]*)?)/g;

// Paths from the repository root named in prose: anywhere in Markdown and CREDITS, between backticks in code comments.
const IN_MARKDOWN = /(?<![\w./@-])(?:client|server|shared|games|worker|public)\/[\w<>./-]*/g;
const IN_COMMENT = /(?<=`)(?:client|server|shared|games|worker|public)\/[\w<>./-]*(?=`)/g;

// A link in the branch could send the writes and moves below outside the checkout.
const links = execFileSync('git', ['ls-files', '-s'], { encoding: 'utf8' }).split('\n').filter((line) => line.startsWith('120000'));
if (links.length) {
  console.error(`Remove the symbolic links first:\n${links.join('\n')}`);
  process.exit(1);
}

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
for (const file of files) {
  const to = moved(file);
  if (/\.(tsx?|m?js|css|md)$|\/CREDITS$/.test(file)) {
    const before = readFileSync(file, 'utf8');
    const after = before.replace(REFERENCE, (all, lead, path) => {
      const target = posix.join(posix.dirname(file), path);
      if (to === file && moved(target) === target) return all;
      const next = posix.relative(posix.dirname(to), moved(target)) || '.';
      return lead + (next.startsWith('.') ? next : `./${next}`);
    });
    const named = after.replace(/(\.md|\/CREDITS)$/.test(file) ? IN_MARKDOWN : IN_COMMENT, moved);
    if (named !== before) writeFileSync(file, named);
  }
  if (to !== file) {
    mkdirSync(dirname(to), { recursive: true });
    renameSync(file, to);
  }
}
