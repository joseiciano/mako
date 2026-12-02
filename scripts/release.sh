#!/usr/bin/env bash
# Tag a verified main commit for production release.
#
# Usage: scripts/release.sh <patch|minor|major> [--sha <sha>] [--dry-run]
#
# The commit must be on origin/main and have a successful post-cutover
# deploy.yml run (staging proof). Only the annotated tag is pushed, never a branch.
set -euo pipefail

# Deploy runs created before this time do not count as staging proof.
# Placeholder in the far future: every run is pre-cutover, so the script refuses
# until the cutover merge sets the real time.
CUTOVER_TIME="2099-01-01T00:00:00Z"
REMOTE="origin"
MAIN_REF="${REMOTE}/main"
WORKFLOW="deploy.yml"

die() {
  echo "release: error: $*" >&2
  exit 1
}

usage() {
  echo "Usage: scripts/release.sh <patch|minor|major> [--sha <sha>] [--dry-run]" >&2
  exit 2
}

# Print the next version for a bump. Args: <bump> <latest tag or empty>.
next_version() {
  local bump="$1" latest="$2" major minor patch
  if [[ -z "$latest" ]]; then
    case "$bump" in
      patch) echo "v0.0.1" ;;
      minor) echo "v0.1.0" ;;
      major) echo "v1.0.0" ;;
    esac
    return
  fi
  IFS=. read -r major minor patch <<<"${latest#v}"
  case "$bump" in
    patch) patch=$((patch + 1)) ;;
    minor) minor=$((minor + 1)); patch=0 ;;
    major) major=$((major + 1)); minor=0; patch=0 ;;
  esac
  echo "v${major}.${minor}.${patch}"
}

# Highest existing vX.Y.Z tag, or empty.
latest_tag() {
  git tag --list 'v*' | grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' | sort -V | tail -n 1 || true
}

# SHAs of successful deploy runs on main created after the cutover.
proven_shas() {
  local runs
  runs="$(gh run list --workflow "$WORKFLOW" --branch main --status success \
    --limit 200 --json headSha,createdAt,conclusion)" || die "gh run list failed"
  jq -r --arg cutover "$CUTOVER_TIME" \
    '.[] | select(.conclusion == "success" and .createdAt > $cutover) | .headSha' <<<"$runs" \
    || die "could not parse gh run list output"
}

main() {
  local bump="" sha="" dry_run=0
  [[ $# -ge 1 ]] || usage
  bump="$1"
  shift
  case "$bump" in
    patch | minor | major) ;;
    *) usage ;;
  esac
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --dry-run) dry_run=1 ;;
      --sha)
        [[ $# -ge 2 ]] || usage
        sha="$2"
        shift
        ;;
      *) usage ;;
    esac
    shift
  done
  if [[ -n "$sha" && ! "$sha" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
    die "--sha must be 7 to 40 hex characters"
  fi

  command -v gh >/dev/null || die "gh is not installed"
  command -v jq >/dev/null || die "jq is not installed"
  gh auth status >/dev/null 2>&1 || die "gh is not authenticated; run 'gh auth login'"

  git fetch --quiet "$REMOTE" main || die "could not fetch main from $REMOTE"
  git fetch --quiet --tags "$REMOTE" || die "could not fetch tags from $REMOTE"

  local proven
  proven="$(proven_shas)"

  if [[ -z "$sha" ]]; then
    local candidate
    while read -r candidate; do
      if grep -qx "$candidate" <<<"$proven"; then
        sha="$candidate"
        break
      fi
    done < <(git rev-list "$MAIN_REF")
    [[ -n "$sha" ]] || die "no main commit has a successful $WORKFLOW run created after the cutover ($CUTOVER_TIME)"
  else
    sha="$(git rev-parse --verify --quiet "${sha}^{commit}")" || die "unknown commit: $sha"
  fi

  git merge-base --is-ancestor "$sha" "$MAIN_REF" || die "$sha is not on $MAIN_REF"
  grep -qx "$sha" <<<"$proven" \
    || die "$sha has no successful $WORKFLOW run on main created after the cutover ($CUTOVER_TIME)"

  local previous new
  previous="$(latest_tag)"
  new="$(next_version "$bump" "$previous")"
  if git rev-parse --verify --quiet "refs/tags/$new" >/dev/null \
    || [[ -n "$(git ls-remote --tags "$REMOTE" "refs/tags/$new")" ]]; then
    die "tag $new already exists"
  fi

  echo "SHA:          $sha"
  echo "Previous tag: ${previous:-none}"
  echo "New tag:      $new"
  echo "Commits:"
  if [[ -n "$previous" ]]; then
    git log --oneline "${previous}..${sha}"
  else
    git log --oneline "$sha"
  fi

  if [[ "$dry_run" -eq 1 ]]; then
    echo "Dry run: no tag created."
    return
  fi

  git tag -a "$new" "$sha" -m "Release $new" || die "could not create tag $new"
  git push "$REMOTE" "refs/tags/$new" || die "could not push tag $new"
  echo "Pushed $new"
}

main "$@"
