#!/usr/bin/env bash
# Runs `pick_node` of deploy/website/prod.sh and deploy/examples/prod.sh for real, without a VM:
# the functions and the variables they need are cut out of each script (the scripts themselves
# refuse to run anywhere but on production) and run in a throwaway HOME with an nvm that has no
# Node 26, so the "install one" branch is the one taken. Node 26 is downloaded from nodejs.org
# by nvm and corepack from the npm registry: the test needs the network (about 10 MB/s: a
# minute for everything).
#
# Per script, three states of the VM's ~/.nvm without a Node 26 (the Node 24 in them is a stub,
# never run):
#   lts    Node 24.17.0, default -> lts/* with alias/lts/* as old as that Node (production on
#          2026-12-12: a plain `nvm install 26` moved the default to v26 for every new shell)
#   node   Node 24.17.0, default -> node (the newest installed: any Node 26 under ~/.nvm moves it)
#   fresh  nvm.sh only: no versions/, no alias (a plain `nvm install` creates default -> 26)
# and after pick_node:
#   - node/ links to the bin dir of a Node 26 that runs, with corepack next to it
#   - ~/.nvm is byte for byte what it was (files, aliases, versions), `nvm alias default` and
#     the Node a new shell gets answer what they answered before
#   - the shell that ran pick_node has the PATH and the NVM_DIR it had, and no nvm function
#   - a second pick_node installs nothing and leaves the link alone
# A fourth state needs no network, production as it is since 2026-12-12:
#   has26  stubs of Node 24.17.0, 26.9.0 and 26.15.0 (with corepack) under ~/.nvm, default -> lts/*
# where node/ has to link to ~/.nvm's v26.15.0 (the newest by version, not by name), nothing is
# installed and no nvm/ appears in the site's directory.
# Last, a control: in the `lts` state a plain `nvm install 26` in ~/.nvm does move the default.
# When that stops being true the states above no longer prove anything.
#
# Usage: deploy/test/pick-node.test.sh [--keep] [<script> ...]
#   <script>  default: deploy/website/prod.sh deploy/examples/prod.sh
#   --keep    leave the throwaway directory behind and print where it is
#   NVM_SH    the nvm.sh to test with (default: ~/.nvm/nvm.sh of whoever runs the test, else
#             v0.40.1 from GitHub)
# shellcheck disable=SC2016 # the single-quoted code is for the child shells to expand
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SYSTEM_PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
NVM_VERSION=v0.40.1
OLD_NODE=v24.17.0
STATES=(lts node fresh has26)

KEEP=0
SCRIPTS=()
while (($#)); do
  case "$1" in
    --keep) KEEP=1 ;;
    -h | --help) sed -n '2,/^set -euo/{/^set -euo/d;s/^# \{0,1\}//;p}' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) SCRIPTS+=("$1") ;;
  esac
  shift
done
((${#SCRIPTS[@]})) || SCRIPTS=("$REPO/deploy/website/prod.sh" "$REPO/deploy/examples/prod.sh")

WORK="$(mktemp -d "${TMPDIR:-/tmp}/pick-node.XXXXXX")"
cleanup() {
  if ((KEEP)); then echo "kept: $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

FAILED=0
CHECKS=0
ok() {
  CHECKS=$((CHECKS + 1))
  echo "  ok    $*"
}
fail() {
  CHECKS=$((CHECKS + 1))
  FAILED=$((FAILED + 1))
  echo "  FAIL  $*"
}
# same <what> <expected> <actual>
same() {
  if [[ "$2" == "$3" ]]; then
    ok "$1"
  else
    fail "$1"
    printf '          expected: %s\n          actual:   %s\n' "$2" "$3"
  fi
}

NVM_SH="${NVM_SH:-$HOME/.nvm/nvm.sh}"
if [[ ! -s "$NVM_SH" ]]; then
  NVM_SH="$WORK/nvm.sh"
  timeout 60 curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/nvm.sh" -o "$NVM_SH"
fi

# in_home <home> <bash code>: a shell with nothing of the caller's but that HOME, as a login
# on the VM would have it (NVM_DIR exported by ~/.bashrc).
in_home() {
  env -i HOME="$1" PATH="$SYSTEM_PATH" TERM=dumb NVM_DIR="$1/.nvm" bash --noprofile --norc -c "$2"
}

# stub_node <nvm dir> <version> [corepack]: what nvm takes for an installed Node.
stub_node() {
  local bin="$1/versions/node/$2/bin" tool
  mkdir -p "$bin"
  for tool in node ${3:+"$3"}; do
    printf '#!/bin/sh\necho %s\n' "$2" >"$bin/$tool"
    chmod +x "$bin/$tool"
  done
}

# make_home <home> <state>
make_home() {
  local home="$1" nvm="$1/.nvm"
  mkdir -p "$nvm"
  cp "$NVM_SH" "$nvm/nvm.sh"
  [[ "$2" == fresh ]] && return
  mkdir -p "$nvm/alias/lts"
  stub_node "$nvm" "$OLD_NODE"
  case "$2" in
    has26)
      stub_node "$nvm" v26.9.0 corepack
      stub_node "$nvm" v26.15.0 corepack
      ;;&
    lts | has26)
      echo 'lts/*' >"$nvm/alias/default"
      echo 'lts/krypton' >"$nvm/alias/lts/*"
      echo "$OLD_NODE" >"$nvm/alias/lts/krypton"
      ;;
    node) echo 'node' >"$nvm/alias/default" ;;
  esac
}

# Every file under ~/.nvm with its checksum, and every directory.
snapshot() {
  (cd "$1/.nvm" && find . -type d -printf '%p/\n' -o -type f -exec sha256sum {} + | sort)
}

# What a person on the VM sees: the default alias, and the Node of a new shell.
default_alias() { in_home "$1" '. "$HOME/.nvm/nvm.sh" --no-use; nvm alias default 2>&1 || true'; }
new_shell_node() { in_home "$1" '. "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; nvm current'; }

# The harness: the script's own NODE_* variables and Node functions around a ROOT of the
# test's, then pick_node twice.
write_harness() { # write_harness <script> <root> <file>
  local script="$1" root="$2" fn
  {
    echo 'set -euo pipefail'
    printf 'ROOT=%q\n' "$root"
    echo 'die() { local code="$1"; shift; echo "prod.sh: $*" >&2; exit "$code"; }'
    sed -n '/^NODE_[A-Z_]*=/p' "$script"
    while read -r fn; do
      sed -n "/^$fn() {\$/,/^}\$/p" "$script"
    done < <(sed -n 's/^\([a-z_0-9]*node[a-z_0-9]*\)() {$/\1/p' "$script")
    cat <<'EOF'
path_before="$PATH"
echo "== first run"
pick_node
echo "LINK1=$(readlink "$NODE_LINK")"
[[ "$PATH" == "$path_before" ]] && echo "SHELL_PATH=unchanged" || echo "SHELL_PATH=$PATH"
declare -F nvm >/dev/null && echo "SHELL_NVM=defined" || echo "SHELL_NVM=none"
echo "SHELL_NVM_DIR=${NVM_DIR-}"
echo "== second run"
pick_node
echo "LINK2=$(readlink "$NODE_LINK")"
EOF
  } >"$3"
}

run_case() { # run_case <script> <state>
  local script="$1" state="$2" name dir home root out link
  name="$(basename "$(dirname "$script")")-$state"
  dir="$WORK/$name"
  home="$dir/home"
  root="$dir/site"
  out="$dir/out.txt"
  mkdir -p "$root"
  make_home "$home" "$state"
  write_harness "$script" "$root" "$dir/harness.sh"
  echo "== ${script#"$REPO/"} — ~/.nvm: $state"

  # The two questions to nvm are asked outside the snapshots: `nvm alias` itself creates an
  # empty alias/lts/ in an ~/.nvm that has none.
  local snap_before snap_after alias_before node_before code=0 started
  alias_before="$(default_alias "$home")"
  node_before="$(new_shell_node "$home")"
  snap_before="$(snapshot "$home")"
  started=$SECONDS
  in_home "$home" "bash $(printf '%q' "$dir/harness.sh")" >"$out" 2>&1 || code=$?
  snap_after="$(snapshot "$home")"
  sed 's/^/      | /' "$out"
  same "pick_node exits 0 ($((SECONDS - started)) s)" 0 "$code"
  ((code == 0)) || return 0

  link="$(readlink "$root/node" || true)"
  if [[ -n "$link" && -x "$link/node" && "$("$link/node" --version)" == v26.* ]]; then
    ok "node/ -> $link runs Node $("$link/node" --version)"
  else
    fail "node/ -> ${link:-<no link>} is not a Node 26"
  fi
  if [[ -x "$link/corepack" ]] && PATH="$link:$SYSTEM_PATH" "$link/corepack" --version >/dev/null; then
    ok "corepack $(PATH="$link:$SYSTEM_PATH" "$link/corepack" --version) next to it"
  else
    fail "no working corepack in $link"
  fi
  # shellcheck disable=SC2088 # a label, not a path
  same "~/.nvm is byte for byte what it was ($(wc -l <<<"$snap_before") entries)" "$snap_before" "$snap_after"
  same "nvm alias default: ${alias_before:-<none>}" "$alias_before" "$(default_alias "$home")"
  same "a new shell's Node: $node_before" "$node_before" "$(new_shell_node "$home")"
  same "the shell that ran pick_node: PATH" "SHELL_PATH=unchanged" "$(grep '^SHELL_PATH=' "$out")"
  same "the shell that ran pick_node: no nvm function" "SHELL_NVM=none" "$(grep '^SHELL_NVM=' "$out")"
  same "the shell that ran pick_node: NVM_DIR" "SHELL_NVM_DIR=$home/.nvm" "$(grep '^SHELL_NVM_DIR=' "$out")"
  if [[ "$state" == has26 ]]; then
    same "node/ is ~/.nvm's newest Node 26" "$home/.nvm/versions/node/v26.15.0/bin" "$link"
    same "no nvm/ in the site's directory" "" "$(find "$root" -mindepth 1 -maxdepth 1 -name nvm)"
    same "the first run installs nothing" "" "$(grep install "$out" || true)"
  fi
  same "the second run keeps the link" "$(grep '^LINK1=' "$out" | cut -d= -f2-)" "$(grep '^LINK2=' "$out" | cut -d= -f2-)"
  if [[ "$(sed -n '/^== second run/,$p' "$out")" == *install* ]]; then
    fail "the second run installed something"
  else
    ok "the second run installs nothing"
  fi
}

control() {
  local home="$WORK/control/home" before after
  make_home "$home" lts
  echo "== control — a plain \`nvm install 26\` in ~/.nvm: lts"
  before="$(default_alias "$home")"
  in_home "$home" '. "$HOME/.nvm/nvm.sh" --no-use && nvm install --no-progress 26' >"$WORK/control/out.txt" 2>&1 || true
  after="$(default_alias "$home")"
  if [[ "$before" == *"$OLD_NODE"* && "$after" == *v26.* ]]; then
    ok "it moves the default: $before => $after"
  else
    fail "it no longer moves the default ($before => $after): the states above prove nothing"
    sed 's/^/      | /' "$WORK/control/out.txt"
  fi
}

echo "nvm $(in_home "$WORK" ". $(printf '%q' "$NVM_SH") --no-use; nvm --version") ($NVM_SH)"
for script in "${SCRIPTS[@]}"; do
  script="$(cd "$(dirname "$script")" && pwd)/$(basename "$script")"
  for state in "${STATES[@]}"; do
    run_case "$script" "$state"
  done
done
control

echo
if ((FAILED)); then
  echo "pick-node.test.sh: $FAILED of $CHECKS checks FAILED"
  exit 1
fi
echo "pick-node.test.sh: $CHECKS checks passed"
