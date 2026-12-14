#!/bin/bash
# list-capabilities.sh <container-name>
#
# Only ever invoked by dispatch.sh (the name is already validated there,
# but re-checked here defensively since this script could in principle be
# run directly). Lists Linux file capabilities (what `setcap` sets) for
# files in the container's conventional system binary directories, so the
# vault can reapply them locally after its own plain `rsync -aH` pull.
#
# Why this exists instead of just adding -X/--xattrs to pull.sh's rsync:
# that was tried and reverted live (see pull.sh's changelog) - -X also
# tries to sync security.selinux along with the intended
# security.capability, and the vault's pull service (SELinux domain
# unconfined_service_t) can't write security.selinux without
# CAP_MAC_ADMIN, which broke every pull under SELinux Enforcing within
# minutes. This script sidesteps that entirely: `setcap` only ever touches
# security.capability, a completely different xattr governed by a
# different, much narrower permission (confirmed live: unconfined_service_t
# can set it directly with no SELinux complication at all).
#
# Restricted to conventional system binary dirs rather than the whole
# filesystem - setcap'd files are essentially always here in practice, and
# a full-tree `getcap -r /` scan is dramatically slower for no real benefit
# (confirmed live on a real container: ~28s full-tree vs ~0.2s restricted,
# identical result).
#
# Output: one "<path> <capability-string>" line per capability-bearing
# file found (getcap's own output format), paths relative to the container
# root. A container with no capability-bearing files just produces no
# output - a normal, supported case, not a failure.

set -euo pipefail

NAME_RE='^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'
name="${1:-}"
[[ "$name" =~ $NAME_RE ]] || { echo "list-capabilities.sh: invalid container name: '$name'" >&2; exit 1; }

if ! machinectl show "$name" --property=State 2>/dev/null | grep -q '^State=running'; then
    echo "list-capabilities.sh: container '$name' is not running - cannot list capabilities" >&2
    exit 1
fi

SCAN_DIRS="/usr/bin /usr/sbin /usr/lib /usr/lib64 /usr/libexec /bin /sbin"

# See pre-snapshot.sh for the detailed rationale - identical mechanism,
# duplicated here rather than shared since these scripts have no common
# sourced library today and dispatch.sh only ever execs one fixed,
# whitelisted script name per command. Not every container has a systemd
# of its own to connect to (e.g. an old CentOS 7 container with no
# systemd inside) - this falls back to nsenter in that case.
#
# Unlike pre-snapshot.sh/snapshot-db.sh, this script's stdout is data the
# vault actually parses (one "<path> <capability>" line per result), not
# just a status message - so stdout and stderr are kept apart here rather
# than merged with 2>&1. Merging them would risk getcap's own stderr
# notes about missing scan dirs (a normal, expected case - see below)
# ending up mixed into the capability list itself.
HOOK_TIMEOUT_SEC="${HOOK_TIMEOUT_SEC:-600}"
run_in_container() {
    local cmd="$1" out rc pid errfile
    errfile=$(mktemp)
    if out=$(systemd-run --machine="$name" --pipe --wait --quiet -- bash -c "$cmd" 2>"$errfile"); then
        rm -f "$errfile"
        printf '%s' "$out"
        return 0
    else
        rc=$?
    fi
    if [[ "$(cat "$errfile")" != *"Failed to connect to"*"bus"* ]]; then
        rm -f "$errfile"
        printf '%s' "$out"
        return "$rc"
    fi
    rm -f "$errfile"

    pid=$(machinectl show "$name" -p Leader --value 2>/dev/null) || true
    if [[ -z "$pid" ]]; then
        return 1
    fi
    if out=$(timeout "$HOOK_TIMEOUT_SEC" nsenter -t "$pid" -a -- env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root bash -c "$cmd" 2>/dev/null); then
        printf '%s' "$out"
        return 0
    else
        rc=$?
    fi
    printf '%s' "$out"
    return "$rc"
}

# getcap just skips (with a stderr note) any dir that doesn't exist on this
# particular container's image - no need to pre-filter the list ourselves.
run_in_container "getcap -r $SCAN_DIRS"

echo "list-capabilities.sh: scan complete for '$name'" >&2
