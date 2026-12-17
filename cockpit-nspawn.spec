Name:           cockpit-nspawn
Version:        0.1.0
Release:        1%{?dist}
Summary:        Cockpit UI for systemd-nspawn containers
License:        LGPL-2.1-or-later
URL:            https://github.com/realmcuser/cockpit-nspawn
Source0:        cockpit-nspawn.tar.gz
BuildArch:      noarch

Requires:       cockpit-bridge >= 300
Requires:       systemd
Requires:       /usr/bin/machinectl
Requires:       rsync

%description
A Cockpit module for managing systemd-nspawn containers via machinectl.
Provides a web interface for listing, starting, stopping, and inspecting
nspawn containers, as well as viewing their journals.

%prep
%setup -q -n cockpit-nspawn

%install
install -d %{buildroot}%{_datadir}/cockpit/nspawn
cp -r * %{buildroot}%{_datadir}/cockpit/nspawn/
rm -rf %{buildroot}%{_datadir}/cockpit/nspawn/pull-backup

# Source-host scripts for pull-backup mode (see PULL-BACKUP-SCRIPT-PACKAGING.md).
# Packaged statically so `dnf update cockpit-nspawn` spreads the latest
# version to every source host this package is installed on, whether or
# not any container has pull-backup enabled yet. BackupDialog.jsx also
# writes these files itself when a container's pull-backup toggle is
# saved, kept as a fallback and to cover any host lacking these RPM files.
#
# /usr/libexec, not /usr/local/lib (github.com/realmcuser/cockpit-nspawn
# issue #2, reported by a real user - /usr/local/lib is for software the
# package manager doesn't own, which these scripts aren't; matches
# nspawn-vault's own engine convention, /usr/libexec/nspawn-vault/).
install -d %{buildroot}/usr/libexec/nspawn-pull
install -m755 pull-backup/dispatch.sh pull-backup/pre-snapshot.sh \
    pull-backup/snapshot-db.sh pull-backup/restore-after-backup.sh \
    pull-backup/list-capabilities.sh \
    %{buildroot}/usr/libexec/nspawn-pull/

# Compat shim for already-configured source hosts: dispatch.sh's old path
# is baked into each one's /root/.ssh/authorized_keys forced-command line
# (restrict,command="/usr/local/lib/nspawn-pull/dispatch.sh" <vault-key>) -
# a plain move would silently break SSH access for every existing
# pull-backup customer on their next `dnf update`, and rewriting
# authorized_keys automatically from a package scriptlet is too invasive
# to do safely/generically. A symlink keeps those working indefinitely;
# new installs/configs use the real new path directly (BackupDialog.jsx's
# PULL_DIR) and never see this one.
install -d %{buildroot}/usr/local/lib/nspawn-pull
ln -s /usr/libexec/nspawn-pull/dispatch.sh %{buildroot}/usr/local/lib/nspawn-pull/dispatch.sh

%files
%dir %{_datadir}/cockpit/nspawn
%{_datadir}/cockpit/nspawn/*
%dir /usr/libexec/nspawn-pull
/usr/libexec/nspawn-pull/dispatch.sh
/usr/libexec/nspawn-pull/pre-snapshot.sh
/usr/libexec/nspawn-pull/snapshot-db.sh
/usr/libexec/nspawn-pull/restore-after-backup.sh
/usr/libexec/nspawn-pull/list-capabilities.sh
%dir /usr/local/lib/nspawn-pull
/usr/local/lib/nspawn-pull/dispatch.sh

%post
# rrsync ships only as a doc file in the rsync package on most distros -
# symlink/copy it onto $PATH if it's not there yet, same check
# BackupDialog.jsx's installPullSourceHostFiles() already does at runtime.
if ! command -v rrsync >/dev/null 2>&1; then
    if [ -f /usr/share/doc/rsync/support/rrsync ]; then
        install -m755 /usr/share/doc/rsync/support/rrsync /usr/local/bin/rrsync || :
    fi
fi
exit 0

%changelog
* Sat Mar 01 2026 Developer <dev@example.com> - 0.1.0-1
- Initial release
