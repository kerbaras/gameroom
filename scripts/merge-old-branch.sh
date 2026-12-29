#!/bin/sh
# Merges a branch made before the move to apps/ and packages/ into the current one:
#
#   git checkout --detach origin/main && scripts/merge-old-branch.sh origin/<branch>
#   git push origin HEAD:<branch>      # the branch now holds main and its own work, in the new folders
#
# It moves the branch, and the commit it started from, to the new folders first, so the merge sees only what the branch
# itself changed. Real conflicts are left in the working tree: fix them, `git add` and `git commit`.
set -eu
branch=$(git rev-parse --verify "$1^{commit}")
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first." >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"

base=$(git merge-base HEAD "$branch")
if git cat-file -e "$base:packages/games" 2>/dev/null; then
  echo "This branch already has the new layout: use git merge." >&2
  exit 1
fi

tmp=$(mktemp -d)
trap 'git worktree remove --force "$tmp/tree" 2>/dev/null; rm -rf "$tmp"' EXIT
cp scripts/new-layout.mjs "$tmp"
git worktree add -q --detach "$tmp/tree" "$base"

# Prints a commit with the content of commit $1 in the new layout; $2 is its parent, if any.
relayout() (
  cd "$tmp/tree"
  git checkout -q --detach "$1"
  node "$tmp/new-layout.mjs"
  git add -A
  git commit-tree "$(git write-tree)" ${2:+-p "$2"} -m "New layout of $1"
  git reset -q --hard
)
moved_base=$(relayout "$base" "")
moved=$(relayout "$branch" "$moved_base")

status=0
git cherry-pick --no-commit "$moved" || status=$?
echo "$branch" > "$(git rev-parse --git-path MERGE_HEAD)"
echo "Merge $1 into the apps and packages layout" > "$(git rev-parse --git-path MERGE_MSG)"
[ $status -eq 0 ] || exit $status
git commit -q --no-edit
echo "Merged $1."
