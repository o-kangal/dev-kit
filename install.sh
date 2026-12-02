#!/usr/bin/env bash
# Installs the kit into Claude Code's user directory, after showing what it will do and asking:
#   ~/.claude/skills/dev-kit -> <kit>/skills/dev-kit
#   ~/.claude/CLAUDE.md      -> <kit>/global/CLAUDE.md
# Both are symbolic links, so `git pull` in the kit updates them. Nothing is copied, downloaded or
# run as root; a file already at a target is moved aside to <name>.bak-<timestamp>, never deleted.
# Optional, and only when you say yes: the CC Safety Net plugin, which Claude Code installs from the
# commit pinned in <kit>/marketplace (see SECURITY.md, "Third-party code in the kit").
#
# Usage: ./install.sh [--dry-run] [--yes] [--uninstall] [--wait] [--safety-net]
#   --dry-run     show the plan and change nothing
#   --yes         don't ask (for scripts; required when there is no terminal to answer in)
#   --uninstall   remove the links this script made, and the plugin if it installed one (asks too)
#   --wait        wait for Enter before exiting, so a terminal window opened for it stays readable
#   --safety-net  install or update CC Safety Net without asking (it is never installed otherwise
#                 without a terminal to ask in)
# Started from a file manager ("Run as a Program"), it reopens itself in a terminal window when it
# has none, and waits for Enter when the file manager opened one for it.
set -euo pipefail

kit=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
claude=${CLAUDE_CONFIG_DIR:-$HOME/.claude}
version=$(cat "$kit/VERSION")

dry_run=false yes=false uninstall=false wait=false safety_net=false
for arg in "$@"; do
  case $arg in
    --dry-run) dry_run=true ;;
    --yes | -y) yes=true ;;
    --uninstall) uninstall=true ;;
    --wait) wait=true ;;
    --safety-net) safety_net=true ;;
    -h | --help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (see --help)" >&2; exit 2 ;;
  esac
done

# Started from a file manager, the script has no terminal and nobody sees its output: it would
# stop at "No terminal to answer in" without a trace. That case looks like this: a graphical
# session, no terminal on stdin or stdout and no controlling terminal, and stdout not read by
# anyone: not a pipe or a file (scripts, `| tee`, Claude's `!` commands), and not under CI or
# Claude Code. Then reopen in the first terminal emulator found, with --wait so the window stays
# open at the end. A socket on stdout is allowed: it is how desktops send app output to the journal.
if ! $yes && ! $wait && [ -n "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ] && [ -z "${CI:-}${CLAUDECODE:-}" ] \
  && [ ! -t 0 ] && [ ! -t 1 ] && [ ! -p /dev/stdout ] && [ ! -f /dev/stdout ] && ! (: </dev/tty) 2>/dev/null; then
  # Terminal servers (ptyxis, gnome-terminal) may not pass this environment on, so it goes in the command.
  run=(env "CLAUDE_CONFIG_DIR=$claude")
  [ -n "${NO_COLOR:-}" ] && run+=("NO_COLOR=$NO_COLOR")
  run+=(bash "$kit/install.sh" --wait "$@")
  for term in ptyxis kgx gnome-terminal konsole xfce4-terminal xterm; do
    command -v "$term" >/dev/null || continue
    case $term in
      ptyxis) exec ptyxis --new-window -- "${run[@]}" ;;
      kgx | gnome-terminal) exec "$term" -- "${run[@]}" ;;
      xfce4-terminal) exec xfce4-terminal -x "${run[@]}" ;;
      *) exec "$term" -e "${run[@]}" ;;
    esac
  done
  message="No terminal emulator found. Open a terminal and run: $kit/install.sh"
  if command -v notify-send >/dev/null; then notify-send "dev-kit installer" "$message" || true; fi
  echo "$message" >&2
  exit 1
fi

# A terminal that ran the script itself, with no shell in between (file managers such as GNOME
# Files open "Run as a Program" this way), closes its window as soon as the script exits. The
# script is then the leader of its terminal session; started from a shell, the shell is.
if ! $wait && [ -t 0 ] && [ -t 1 ] && [ "$(ps -o sid= -p $$ 2>/dev/null | tr -d ' ')" = "$$" ]; then
  wait=true
fi

# In a window opened for the installer, keep the result readable until Enter, on failure too.
if $wait; then
  pause() {
    local status=$?
    printf '\nPress Enter to close this window. '
    { read -r _ </dev/tty; } 2>/dev/null || true
    exit "$status"
  }
  trap pause EXIT
fi

# Colors only on a terminal, and never with NO_COLOR (https://no-color.org).
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  bold=$'\e[1m' dim=$'\e[2m' green=$'\e[32m' yellow=$'\e[33m' red=$'\e[31m' cyan=$'\e[36m' reset=$'\e[0m'
else
  bold='' dim='' green='' yellow='' red='' cyan='' reset=''
fi
ok="${green}✓${reset}" warn="${yellow}!${reset}" fail="${red}✗${reset}"
home() { echo "${1/#$HOME/\~}"; }
section() { printf '\n%s%s%s\n' "$bold" "$1" "$reset"; }

# What gets installed: target, source, and what it is for.
targets=("$claude/skills/dev-kit" "$claude/CLAUDE.md")
sources=("$kit/skills/dev-kit" "$kit/global/CLAUDE.md")
purposes=(
  "The /dev-kit skill: set up, extend and update projects together with you."
  "Global preferences, loaded in every Claude Code session (language, commit approval, pinned dependencies, ...)."
)

# The state of one target:
#   linked  already points into this kit
#   stale   a link from an earlier install: into another copy of the kit, or to the same place in
#           a kit that has moved (the link is broken); replaced without a backup, it holds nothing
#   taken   anything else (your own file or link); moved aside before linking
#   free    nothing there
state() {
  local target=$1 source=$2 suffix=${2#"$kit"/}
  if [ -L "$target" ]; then
    local points
    points=$(readlink "$target")
    if [ "$points" = "$source" ]; then echo linked; return; fi
    if [ "${points%/"$suffix"}" != "$points" ]; then
      local root=${points%/"$suffix"}
      if [ ! -e "$target" ] || [ -f "$root/bin/dev-kit.mjs" ]; then echo stale; return; fi
    fi
    echo taken
  elif [ -e "$target" ]; then echo taken
  else echo free; fi
}

if $uninstall; then mode=uninstaller; else mode=installer; fi
printf '\n%s┌──────────────────────────────────────────┐%s\n' "$cyan" "$reset"
printf '%s│%s  %s%-38s%s  %s│%s\n' "$cyan" "$reset" "$bold" "dev-kit $version $mode" "$reset" "$cyan" "$reset"
printf '%s└──────────────────────────────────────────┘%s\n' "$cyan" "$reset"

if ! $uninstall; then
  section "What this kit is"
  cat <<EOF
  A development system for Claude Code projects, ready on day one:
  an agent-ready plan (AGENTS.md, SPEC.md, TASKS.md and the next-task skill),
  Claude permissions, CI with secret scanning and CodeQL, Dependabot, rulesets,
  security docs, and modules for TypeScript, Rust, Python, Docker Compose,
  Cloudflare Pages, Tauri desktop releases and OWASP security reviews.

  In a project, say ${bold}/dev-kit init${reset} (or "add the dev kit to this project").
  Claude looks at the repository, decides every choice with you, and writes
  nothing before you approve the plan.
EOF

  section "Requirements"
  missing=false
  if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ]; then
    echo "  $ok node $(node --version)"
  else
    echo "  $fail node 22 or newer ${dim}(the kit's renderer is a Node script)${reset}"; missing=true
  fi
  if command -v git >/dev/null; then echo "  $ok git $(git --version | cut -d' ' -f3)"; else echo "  $fail git"; missing=true; fi
  if command -v claude >/dev/null; then echo "  $ok claude ${dim}(Claude Code)${reset}"; else echo "  $warn claude not on PATH ${dim}(the links work once Claude Code is installed)${reset}"; fi
  if command -v gh >/dev/null; then echo "  $ok gh ${dim}(licenses, GitHub settings)${reset}"; else echo "  $warn gh missing ${dim}(optional: licenses and GitHub settings)${reset}"; fi
  if command -v docker >/dev/null || command -v podman >/dev/null; then echo "  $ok docker/podman ${dim}(actionlint checks)${reset}"; else echo "  $warn docker missing ${dim}(optional: actionlint checks are skipped)${reset}"; fi
  if $missing; then printf '\n  %s Install the missing requirements, then run this again.\n\n' "$fail"; exit 1; fi
fi

if $dry_run; then section "Plan ${dim}(dry run: nothing will change)${reset}"; else section "Plan"; fi
changes=0
for i in "${!targets[@]}"; do
  target=${targets[$i]} source=${sources[$i]}
  current=$(state "$target" "$source")
  printf '  %s%s%s\n' "$bold" "$(home "$target")" "$reset"
  if $uninstall; then
    if [ "$current" = linked ] || [ "$current" = stale ]; then
      echo "    ${yellow}remove${reset} the link to $(home "$(readlink "$target")")"; changes=$((changes + 1))
    else
      echo "    ${dim}nothing to do: not a link this kit made${reset}"
    fi
    continue
  fi
  echo "    ${dim}${purposes[$i]}${reset}"
  case $current in
    linked) echo "    $ok already linked to $(home "$source")" ;;
    free) echo "    ${green}link${reset} → $(home "$source")"; changes=$((changes + 1)) ;;
    stale)
      if [ -e "$target" ]; then why="another copy of the kit"; else why="a kit that is no longer there"; fi
      echo "    ${yellow}update${reset} an earlier install: it points to $why ($(home "$(readlink "$target")"))"
      echo "      → $(home "$source") ${dim}(no backup needed: it is only a link)${reset}"; changes=$((changes + 1)) ;;
    taken)
      echo "    $warn something is already there: ${yellow}move it aside${reset} to $(home "$target").bak-<timestamp>"
      echo "      then ${green}link${reset} → $(home "$source")"; changes=$((changes + 1)) ;;
  esac
done

# CC Safety Net, the optional plugin. Its state: none, current (the pinned commit), outdated (another
# commit), or unknown (no claude or node to ask). The official marketplace's copy is reported, since
# both would run on every tool call.
sn_id=cc-safety-net@dev-kit
sn_manifest=$kit/marketplace/.claude-plugin/marketplace.json
sn_sha=$(sed -n 's/.*"sha": "\([0-9a-f]\{40\}\)".*/\1/p' "$sn_manifest")
sn_version=$(sed -n 's/.*CC Safety Net \(v[0-9.]*\):.*/\1/p' "$sn_manifest")
sn_installed=${CLAUDE_CODE_PLUGIN_CACHE_DIR:-$claude/plugins}/installed_plugins.json
# Prints "<commit> <install path>" of an installed plugin, or nothing.
sn_record() {
  [ -f "$sn_installed" ] || return 0
  node -e 'const [file, id] = process.argv.slice(1); const e = (JSON.parse(require("fs").readFileSync(file, "utf8")).plugins ?? {})[id]?.[0]; if (e) console.log((e.gitCommitSha ?? "-") + " " + e.installPath);' "$sn_installed" "$1" 2>/dev/null || true
}
if ! command -v claude >/dev/null || ! command -v node >/dev/null; then sn_state=unknown
else
  record=$(sn_record "$sn_id")
  if [ -z "$record" ]; then sn_state=none
  elif [ "${record%% *}" = "$sn_sha" ]; then sn_state=current
  else sn_state=outdated; fi
fi
sn_official=false
if [ "$sn_state" != unknown ] && [ -n "$(sn_record cc-safety-net@cc-marketplace)" ]; then sn_official=true; fi

# Whether Claude Code has the plugin enabled.
sn_enabled() {
  claude plugin list --json 2>/dev/null \
    | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => process.exit(JSON.parse(s || "[]").some((p) => p.id === process.argv[1] && p.enabled) ? 0 : 1));' "$sn_id"
}
# Feeds the installed hook the call Claude Code would send for `git reset --hard`; it must deny it.
sn_self_test() {
  local path
  path=$(sn_record "$sn_id"); path=${path#* }
  [ -n "$path" ] && printf '%s' '{"session_id":"dev-kit-install","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git reset --hard"},"cwd":"/"}' \
    | node "$path/dist/bin/cc-safety-net.js" hook --coding-cli 2>/dev/null | grep -q '"permissionDecision":"deny"'
}

section "CC Safety Net ${dim}(optional)${reset}"
sn_do=false
if $uninstall; then
  if [ "$sn_state" = current ] || [ "$sn_state" = outdated ]; then
    echo "  ${yellow}remove${reset} the $sn_id plugin and the kit's dev-kit marketplace"; changes=$((changes + 1)); sn_do=true
  else
    echo "  ${dim}nothing to do: not installed by this kit${reset}"
  fi
else
  cat <<EOF
  ${dim}A Claude Code plugin that reads every command and file access before it runs
  and blocks destructive ones (git reset --hard, rm -rf on the wrong target) and
  reads of secrets (.env, SSH keys), in every project. Projects set up with the
  kit commit its policy in .cc-safety-net/policy.json (strict). Installed from
  the commit the kit pins, $sn_version (${sn_sha:0:12}); updates come with the kit.${reset}
EOF
  case $sn_state in
    unknown) echo "  $warn skipped: needs claude and node on PATH" ;;
    current)
      if ! sn_enabled; then echo "  $warn installed but disabled in Claude Code; turn it on with: claude plugin enable $sn_id"
      elif sn_self_test; then echo "  $ok installed, $sn_version; self-test: git reset --hard is blocked"
      else echo "  $fail installed, but the self-test failed: git reset --hard was not blocked. Reinstall with: $(home "$kit")/install.sh --uninstall, then install again"; fi ;;
    outdated | none)
      if [ "$sn_state" = outdated ]; then what="${yellow}update${reset} to $sn_version (the kit's pin moved)"; else what="${green}install${reset} $sn_version"; fi
      if $safety_net; then echo "  $what"; changes=$((changes + 1)); sn_do=true
      elif $dry_run; then echo "  $what ${dim}(asked about when you run it, or pass --safety-net)${reset}"
      elif $yes || [ ! -t 0 ]; then echo "  ${dim}not installed now; to install it later: $(home "$kit")/install.sh --safety-net${reset}"
      else
        printf '  %s? [y/N] ' "$what"
        read -r answer
        case $answer in [yY] | [yY][eE][sS]) changes=$((changes + 1)); sn_do=true ;; *) echo "  ${dim}skipped; install it later with $(home "$kit")/install.sh --safety-net${reset}" ;; esac
      fi ;;
  esac
  if $sn_official; then echo "  $warn cc-safety-net@cc-marketplace (the official, unpinned copy) is installed too: both run on every tool call. Remove it with: claude plugin uninstall cc-safety-net@cc-marketplace"; fi
fi

if [ "$changes" = 0 ]; then printf '\n  %s Nothing to change.\n\n' "$ok"; exit 0; fi
if $dry_run; then printf '\n  %d change(s) planned. Run without --dry-run to apply them.\n\n' "$changes"; exit 0; fi

if ! $yes; then
  if [ ! -t 0 ]; then
    printf '\n  %s No terminal to answer in. Run this in a terminal, or pass --yes to apply without asking.\n\n' "$warn"
    exit 1
  fi
  printf '\n  %sApply %d change(s)?%s [y/N] ' "$bold" "$changes" "$reset"
  read -r answer
  case $answer in
    [yY] | [yY][eE][sS]) ;;
    *) printf '  Nothing changed.\n\n'; exit 0 ;;
  esac
fi

if $uninstall; then section "Uninstalling"; else section "Installing"; fi
for i in "${!targets[@]}"; do
  target=${targets[$i]} source=${sources[$i]}
  current=$(state "$target" "$source")
  if $uninstall; then
    if [ "$current" = linked ] || [ "$current" = stale ]; then rm "$target" && echo "  $ok removed $(home "$target")"; fi
    continue
  fi
  case $current in
    linked) echo "  $ok $(home "$target") ${dim}(unchanged)${reset}" ;;
    stale) ln -sfn "$source" "$target" && echo "  $ok updated $(home "$target") → $(home "$source")" ;;
    taken | free)
      if [ "$current" = taken ]; then
        backup="$target.bak-$(date +%Y%m%d%H%M%S)"
        mv "$target" "$backup" && echo "  $ok moved the old one to $(home "$backup")"
      fi
      mkdir -p "$(dirname "$target")"
      ln -s "$source" "$target" && echo "  $ok linked $(home "$target") → $(home "$source")"
      ;;
  esac
done

if $sn_do && $uninstall; then
  claude plugin uninstall "$sn_id" >/dev/null && echo "  $ok removed the $sn_id plugin"
  claude plugin marketplace remove dev-kit >/dev/null && echo "  $ok removed the dev-kit marketplace"
elif $sn_do; then
  # The dev-kit marketplace is this kit's directory; one left by another copy of the kit is replaced.
  registered=$(claude plugin marketplace list --json 2>/dev/null \
    | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { const m = JSON.parse(s || "[]").find((x) => x.name === "dev-kit"); if (m) console.log(m.path ?? m.installLocation ?? "?"); });' || true)
  if [ -n "$registered" ] && [ "$registered" != "$kit/marketplace" ]; then claude plugin marketplace remove dev-kit >/dev/null; registered=; fi
  if [ -n "$registered" ]; then claude plugin marketplace update dev-kit >/dev/null; else claude plugin marketplace add "$kit/marketplace" >/dev/null; fi
  if [ "$sn_state" = outdated ]; then claude plugin update "$sn_id" >/dev/null; else claude plugin install "$sn_id" >/dev/null; fi
  record=$(sn_record "$sn_id")
  if [ "${record%% *}" != "$sn_sha" ]; then echo "  $fail CC Safety Net: installed commit ${record%% *}, expected $sn_sha"; exit 1; fi
  if ! sn_enabled; then echo "  $fail CC Safety Net is installed but not enabled in Claude Code"; exit 1; fi
  if ! sn_self_test; then echo "  $fail CC Safety Net is installed, but the self-test failed: git reset --hard was not blocked"; exit 1; fi
  echo "  $ok CC Safety Net $sn_version installed from ${sn_sha:0:12}; self-test: git reset --hard is blocked"
fi

section "Done"
if $uninstall; then
  echo "  The kit is no longer linked. Backups (*.bak-*) stay where they are."
else
  cat <<EOF
  ${bold}Next${reset}
  • Start a new Claude Code session: the global preferences (and CC Safety Net) load at session start.
  • In a project, run ${bold}/dev-kit init${reset}.
  • Update the kit later with ${bold}git -C $(home "$kit") pull${reset}; the links follow it.
  • Undo with ${bold}$(home "$kit")/install.sh --uninstall${reset}.
EOF
fi
echo
