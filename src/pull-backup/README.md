# Vendored source-host scripts

`dispatch.sh`, `pre-snapshot.sh`, `snapshot-db.sh`, `restore-after-backup.sh`,
and `list-capabilities.sh` are byte-identical copies of the same files in
the `nspawn-vault` repo (`nspawn-vault/source-host/*.sh`), which is the
canonical source. `example.hook` and `example.cnf` are likewise copies of
the templates used to document the `.hook`/`.cnf` file formats (the
latter also referenced directly from `snapshot-db.sh`'s own comment).
They're duplicated here rather than imported from a sibling checkout so
this publicly-listed repo keeps building standalone for anyone who clones
it without also having `nspawn-vault` on disk.

**A GitHub Actions workflow
(`.github/workflows/pull-backup-sync-check.yml`) now diffs all seven
files against `nspawn-vault/source-host/` on every push/PR that touches
this directory, and once a day on a schedule** (so drift introduced on
`nspawn-vault`'s side alone - not just here - gets caught too, by filing
a tracking issue). Treat its failure as a real bug, not a flaky check.

`BackupDialog.jsx` imports the five `.sh` files as raw text (see the
`.sh: 'text'` loader in `build.js`) and writes them verbatim to
`/usr/libexec/nspawn-pull/` on the source host when pull-backup mode is
enabled for a container — it does not reimplement any of their logic in JS.
(Moved from `/usr/local/lib/nspawn-pull/` 2026-12-17, github.com/realmcuser/
cockpit-nspawn issue #2 - that path is now a compat symlink to `dispatch.sh`
only, kept indefinitely since it may still be wired into an older
installation's `authorized_keys`; see `cockpit-nspawn.spec` and
`dispatch.sh`'s own header comment.)

**If `nspawn-vault/source-host/*.sh` changes, re-sync here by hand:**

```bash
cp /root/nspawn-vault/source-host/{dispatch.sh,pre-snapshot.sh,snapshot-db.sh,restore-after-backup.sh,list-capabilities.sh,example.hook,example.cnf} \
    /root/nspawn-cockpit/src/pull-backup/
```

A new script added here also needs: an import + `cockpit.file(...).replace(...)`
+ `chmod` entry in `BackupDialog.jsx`'s `installPullSourceHostFiles()`, an
`install`/`%files` line in `cockpit-nspawn.spec`, and a new pair added to
the sync-check workflow's `pairs` list.

This has already drifted three times (see `PULL-BACKUP-SCRIPT-PACKAGING.md`,
`PULL-BACKUP-SCRIPT-SYNC.md`, and `PULL-BACKUP-NSENTER-FALLBACK.md` in the
repo root) — once when `pre-snapshot.sh` was added on the vault side, once
when `list-capabilities.sh` was (synced 2026-10-16), and once when the
`nsenter` fallback and `example.hook`'s dump path were fixed on the vault
side but never synced here until a real customer backup broke (2026-12-14,
same day the sync-check workflow above was added specifically to stop this
happening a fourth time).

`dispatch.sh`'s `NAME_RE` must stay in sync with `nspawn-vault`'s
`web/backend/vault_config.py` `_CONTAINER_NAME_RE` and with
`CONTAINER_NAME_RE` in `../BackupDialog.jsx` — all three are the same trust
boundary from different sides. Currently: `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`.
