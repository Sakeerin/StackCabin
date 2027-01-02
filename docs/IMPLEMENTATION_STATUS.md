# Implementation and verification status

Development version: **0.1.0**, checked on **2 January 2027**.
This is a working development preview. The simultaneous Windows/macOS/Ubuntu
production acceptance gate remains open.

## Implemented

- Tauri 2/React desktop UI: dashboard, projects/details/logs, runtimes, shared
  services, SQL console, backups and settings; English/Thai and light/dark/system.
- Nine create/detect presets: static, PHP, Laravel, Node, Express, Vue, React,
  Nest and Next. Imports inspect framework and npm/pnpm/Yarn lock files.
- Explicit project trust, read-only setup plans, generated typed Rust/TypeScript
  IPC, SQLite metadata, portable project manifests and separate runtime locks.
  Setup previews share command builders with execution; unavailable runtime pins
  block installation before the first download. Stale UI reviews are discarded.
- Project configuration offers individual environment rows and a JSON editor.
  Populated rows are masked when loaded. The manifest stores plain text, so
  credentials must stay out of these fields. Duplicate names, reserved names,
  malformed values and pending or failed native reviews block saving.
- Managed per-project PHP/Node versions and package managers; Caddy reverse proxy
  and FastCGI, multiple processes/projects, port fallback, readiness checks and
  streamed logs. History and live delivery share sequence numbers so the UI
  retains the latest 2,000 events in order across projects. Loopback health
  checks ignore machine proxies and redirects.
- Signed catalog and checksum verification, archive traversal checks, bounded
  transport retries, cancellation, offline archives and receipt-last installation.
  Official PHP archive and Node distribution aliases retain exact versions/hashes.
  The legacy CA bundle resolves to its official dated archive only when the signed
  component/URL/hash match; changed upstream latest bytes are never accepted.
- Windows Job Objects and Unix process groups/watchdogs contain owned children.
  Shutdown closes admission, cancels preparation/downloads, drains accepted
  backup/database work and waits for real cleanup before exit. Repeated Quit
  cannot bypass shutdown; closing a window can keep projects running in the tray.
- Project commands share one admission guard per project: start/stop/restart, settings,
  dependency preparation, database attachment/queries, backup and forget reject
  overlapping work until the accepted operation finishes cleanup. Cancellation
  retains that guard until cleanup; other projects remain available. Backup
  restarts its project under the existing guard. Untrusted starts reject before
  starting a database or rewriting the selected port in project settings.
- Shared MariaDB/PostgreSQL with separate project accounts, OS keychain
  credentials, per-project SQLite and logical database dump/restore.
- Backup/restore into new project/database identities; source files remain when
  forgetting a project. Secrets, dependencies and runtime folders are excluded
  by default. Staging cleanup preserves unrelated files; archive export never
  replaces an existing destination, including one created during the copy.
- Backup publication counts actual expanded bytes across project files, rewritten
  settings, database snapshots and its manifest. Creation shares extraction's
  12-GiB/199,999-entry ceilings and enforces the reader's manifest-size ceiling.
  A root directory makes backups with no included project files restorable.
- Project backups record empty child directories and ordinary Unix source-file
  permissions. ZIP extraction restores only rwx bits, discarding setuid/setgid/
  sticky bits and rejecting symlinks. App-managed manifests stay private; database
  snapshots/control records retain private modes. The v1 backup schema is unchanged.
  Unix restore staging is created owner-only before extracting any payload.
  Files are made owner-readable only inside that staging area for integrity
  checks/copying, then their original rwx modes are applied after writes finish.
  Restore credential identity travels through an internal UUID result; archives
  containing the reserved restore marker are rejected before destination writes.
  Directory permissions use platform defaults; ownership/ACLs are not archived.
- Atomic configuration publication syncs a complete staged file on the destination
  filesystem, cleans failed staging and retries Windows access/sharing locks for
  up to one second while preserving the last good document.
- Normal Windows NSIS, Ubuntu deb/AppImage and separate macOS ARM/Intel DMGs.
  Windows online/offline setup verifies pinned Microsoft prerequisites; offline
  `-CheckOnly` validates the complete payload without executing an installer.
- Native release byte verification requires a retained manifest SHA-256, checks
  the complete local inventory and offers bounded HTTPS streaming checks after
  public hosting. Small review evidence binds the candidate ZIP to its producer.
- Unsigned catalog proposals verify the pinned base trust root, preserve existing
  entries, reject metadata changes under immutable IDs, and check the complete
  target/version/executable matrix. Public-byte verification is a separate mode;
  neither mode signs the catalog or grants production approval.
- Exact-byte catalog signing validates a separately pinned, fully hosted handoff
  before accessing an Ed25519 key. It checks the independently selected public
  key, rejects the known development identity and writes a new staged catalog
  with a final signature receipt. Read-only preflight opens no key; signing does
  not change shipping resources or grant production approval.
- Packaging admission verifies the exact signing outputs against independently
  retained receipt/public-key hashes. Catalog-only preflight precedes the installer
  matrix; each exact checkout repeats it before build tools or certificate access.
  The gate never accesses a catalog private key or grants production approval.
- Publisher refresh preserves every existing ID's full metadata, rejects duplicate
  or malformed records before selecting a key, and retains newly resolved default
  priority. CA discovery bypasses the mutable URL cache and requires exact bytes
  from a dated official archive before proposing new records. Legacy signed URLs
  remain unchanged when the same CA bytes are resolved again.
- Offline pack network assembly streams archives to staging while hashing, checks
  advertised and actual lengths and bounds redirects to HTTPS. Cancellation covers
  stalled headers/bodies; transport or disk failure cannot complete a pack. The
  shared metadata helper and native app runtime downloader remain separate.
- Read-only preview discovery checks successful main-branch producer identity,
  per-platform artifacts, exact source provenance, ZIP digests and expiration.
  Explicit producer choices never fall back. Normal-installer consumers reject
  missing/expired downloads before assembly; source/catalog compatibility remains
  independently required. See [preview downloads](PREVIEW_INSTALLERS.md).
- The preview downloader verifies the GitHub ZIP digest and the target's
  installer names and checksums before publishing each ZIP. It reuses verified
  downloads and intact parts on retry. The Windows VM kit shares this transport.
- Separate internal Unix QA app/catalog/credential identities and matching offline
  runtime packs; distributed QA apps exclude E2E plugins. See [QA usage](QA_DESKTOP.md).

## Current verification

The environment editor in [`98e91e7`](https://github.com/Sakeerin/StackCabin/commit/98e91e70507bab367e982e38dbe46e9447176ac5)
preserves empty strings, whitespace, Thai text and multiline values across
mode switches. Frontend tests cover duplicate JSON keys (including escaped
names), case-insensitive collisions on Windows, removal and editing of rows,
and invalid or pending configuration reviews. Rust checks reject embedded
NUL characters and conflicting Windows names before writing project settings.
The desktop test adds a variable to an untrusted project, saves it, and compares
the native snapshot with the file on disk while confirming trust remains off.

All four ZIPs from [installer run 53216168074](https://github.com/Sakeerin/StackCabin/actions/runs/53216168074)
are retained in `artifacts/preview-53216168074/`. Their SHA-256 digests matched
GitHub, and all five packages matched the included checksums. A separate
PowerShell check matched the Windows executable inside the ZIP to the offline
installation report. The download fix in `a105998` changed only the Python
transfer helper, its tests and the preview download guide. Its
[cross-platform CI run](https://github.com/Sakeerin/StackCabin/actions/runs/53218653262)
passed all eleven jobs.

On 2 January, a local Windows check of all four ZIPs from
[installer run 53117696931](https://github.com/Sakeerin/StackCabin/actions/runs/53117696931)
used a Thai output folder with spaces. Both CP1252 and UTF-8 logs completed
without downloading the archives again. All five installers inside the ZIPs
matched the previously extracted copies. The 31 December VM kit still passed
its separate local archive and evidence checks. The source comparison between
`08e1aaa` and `53c6596` found only tooling and documentation changes, with
identical catalog and Windows prerequisite hashes.

The Runtimes page can export verified archives from the local download cache.
The app stages the copies under the selected parent and publishes a new folder
only after verification finishes. Missing, nonregular and damaged files are
reported individually. Cancellation and an empty cache leave no output folder.
The desktop test checks the exported folder through the receiving IPC command.
Native CI exercises installation into a fresh data directory with unreachable
HTTP and HTTPS proxies and then checks the running projects. This covers the
available development catalog, including Composer archive transfer on Unix.
Running Composer still requires PHP.

**Manage download cache** lists regular files named by the current platform's
catalog. Shared archives count once. The review shows actual file sizes and
starts with no selection. Cleanup holds the runtime installation lock, checks
the selected names, sizes and modification times again, and skips unrelated
files. It rejects redirected cache directories. If an OS error interrupts
deletion, reopen the dialog to review remaining files. Deleting cached archives
keeps installed tools, projects and previously exported copies.

Offline runtime inspection uses the application's signed catalog for the current
platform. Missing, damaged and unreadable files cannot be selected for install.
The Runtimes picker and project setup use the same cancellable batch operation.
It skips installed versions and checks every selected archive before changing
the cache or installing the first tool. A failed or cancelled batch keeps
completed installations and requires a new scan before retrying. The selected
folder persists across navigation until the user switches back to downloads.
Installation streams the selected archive into a temporary file and verifies
its digest before replacing any existing cache entry. A Windows regression
test covers a corrupt cache and an archive changed after inspection. The real
Windows offline pack passed the read-only check for all 11 entries.

On 24 December, the [Unix QA pack builder](RELEASING.md#internal-unix-runtime-packs)
assembled Linux x64, macOS Intel and macOS ARM64 runtime packs on Windows.
All 33 target entries matched the signed base catalog and the retained November
candidate. Each pack passed a separate receipt, signature and archive check.
The base catalog still has 32 entries. These checks cover assembly and transfer
integrity only. Each desktop test needs a matching QA build.
The old Actions producer downloads have expired. A new hosted combined-stack
run needs fresh reviewed producer artifacts.

On 26 December, the [standalone Unix probe](RELEASING.md#internal-unix-runtime-packs)
ran the retained Linux x64 pack twice on Ubuntu 24.04.1 under WSL2. Both
ordinary-user runs used a new network namespace with loopback as its only
interface. All eleven entries passed, including Node 22 and 24 concurrently
behind Caddy, PHP 8.4.27 and 8.5.12 through FastCGI with SQLite, MariaDB
12.3.3 and PostgreSQL 18.6 with separate project accounts and logical
dump/restore. The second run is recorded in `artifacts/unix-qa-linux-20261226.log`.
The two macOS packs still need this execution check on matching hardware.
This probe exercises binaries directly. Desktop, OS keychain and clean Ubuntu
machine acceptance remain separate.

In `dbc0188`, the project Logs tab combines literal case-insensitive search
with filters for status changes, application errors, stdout and stderr. The
core identifies the stream in the typed event so text printed by a process
cannot change that classification. Scrolling up suspends automatic scrolling.
Pausing freezes the current project's visible history while the core keeps
collecting events. Resume applies the same filters to the current history
of up to 2,000 events shared across projects.

The process reader retains at most the first 16 KiB of a line and consumes
the rest before emitting the next event. Tests cover a 2 MiB line followed
by empty and Thai lines, EOF without a final newline, stream labels, history
rollover, manual scrolling and the Thai and English controls. The desktop
test pauses the view and receives another stop event from the native core
before resuming.

The Runtimes page lists the projects that need each tool and links directly
to their settings via project details. The Unused filter totals the installed
size of versions with no project references. Setup and removal share the same
selection rules for PHP and Node pins, Caddy, Composer, CA certificates, pnpm,
Yarn and attached database servers. Direct Node entry points can select a
package manager through their lockfile. SQLite requires no server package.

The native removal command checks project references again and refuses to
remove tools while an installation holds the runtime lock. The desktop test
checks a stopped project's disabled Remove button and calls native removal
directly to verify rejection. It forgets the test project, removes its unused
Node version via the UI and verifies that the source file is still present.

The restore dialog shows the project, date and contents of a selected backup.
For an external ZIP, the native inspector checks the manifest and database
snapshot presence before submission. Restore repeats these checks and verifies
file checksums before creating the destination. A database restore requires
explicit trust. A files-only restore can leave the new project untrusted.
Changing the archive or destination resets trust. Cancelling the file picker
preserves the selection, while an invalid replacement clears it.

The desktop test selects the older of two SQLite backups and attempts to
restore into the source directory. After the in-dialog error, it retries with
a new Thai folder name and checks the source and restored files and SQL rows
independently. The test supplies a one-time folder path in the E2E build.
Native picker interaction remains a manual acceptance check.

Backups preserve nested Thai filenames and spaces. On Unix a literal backslash
in a filename used to become a directory separator in the ZIP. On Linux, a
non-UTF-8 filename could also lose its original spelling. The writer now reports
the source path and discards the incomplete archive in both cases. After the
user renames the entry, a new backup can be created and restored.

The 11 December restore tests rejected six inconsistent combinations of database
settings, snapshot metadata and ZIP contents. Each rejection left the destination
available for a subsequent valid restore. On a Windows runner, the same core
restored MariaDB and PostgreSQL dumps and verified the stored rows. An upgrade
from the 10 December preview to an unpublished candidate at `62e94ec` preserved
ten projects, five databases, eleven tools and 79 file hashes in the custom data
folder. The candidate opened the populated database on ten consecutive starts.
[Windows upgrade results](https://github.com/Sakeerin/StackCabin/actions/runs/48732011149)

The 5 December import flow reads numeric Node.js and PHP version hints before
setup review. Windows integration tests exercised both languages in one Laravel
folder with a Thai name, verified the versions saved at import, and confirmed
that the saved StackCabin manifest takes precedence on a later detection. A
separate case verified fallback for malformed hints and the unavailable-version
state for a requested patch absent from the catalog.

The bundled inventory identifies the declared licenses of all 42 locked crate
versions without root notices. For 40 of them it embeds the publisher's
license or attribution text from 25 revision-pinned URLs (18 distinct file
contents). The selectors entry links to the MPL source header. The wdio entry
records its test-only use and the outstanding source mismatch. Each build
verifies the local copies against their SHA-256 values, including builds with
an empty Cargo cache. [Source map](../resources/cargo-notices/sources.json)

On 4 December the [upstream review](cargo-notice-review-20261204.json)
identified revision-pinned license or attribution files for 37 of the 42 crate
versions without a root notice. The reported manifests match the crate archives,
including two `dlopen2` manifests that differ only in line endings. Reviewers
should read the package-specific terms in the objc2 workspace and the license
section of the r-efi README alongside its AUTHORS file.
[objc2 licensing](https://github.com/madsmtm/objc2/blob/7b1abfd750a2cacaea71d6a56ecfb83cb7de560b/LICENSE.md)
and [r-efi licensing](https://github.com/r-efi/r-efi/blob/7e1b0322d31d625f81a5656096330934f9cd835d/README.md#license).

Four additional versions have manually verified sources:

- `libappindicator-sys 0.9.0` identifies the repository in its archived CHANGELOG.
  Its original manifest matches the committed `sys/Cargo.toml` byte for byte.
  The root LICENSE-APACHE and LICENSE-MIT match the copies in the locked sibling
  `libappindicator 0.9.0` archive. [Upstream tree](https://github.com/tauri-apps/libappindicator-rs/tree/eafd1e3682a1247f595410266091e9684021cb6f)
- `selectors 0.38.0` declares MPL-2.0 in the manifest. Its archived `lib.rs`
  matches the pinned source containing the MPL header.
  [Source header](https://github.com/servo/stylo/blob/572ecba2d1600e7c3d490586692a209faf703baa/selectors/lib.rs#L1)
- The `winapi-i686-pc-windows-gnu` and `winapi-x86_64-pc-windows-gnu` archives
  at 0.4.0 omit a VCS revision. The publisher's import-library manifest history
  identifies commit `9497609`. All 1,390 i686 and 1,419 x86_64 regular source
  and library files matched the Git blobs under the corresponding architecture
  directory, including the binary import libraries. The comparison used the
  SHA-256-pinned crate archives, mapped `Cargo.toml.orig` to `Cargo.toml` and
  excluded Cargo's generated manifest. The root license files at that commit
  have SHA-256 values `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1`
  (Apache) and `5b19674a1db628a475850a131956ed49521b744e3dda8f5a94141f9aba681219`
  (MIT). [Publisher commit](https://github.com/retep998/winapi-rs/commit/9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa)

For the remaining crate, `tauri-plugin-wdio 1.5.0`, the publisher recorded a
dirty checkout. Ten regular files match the recorded commit, including the
original manifest. The archived `Cargo.lock` differs and seven files under
`permissions/autogenerated/` are absent at that revision. This comparison
excludes Cargo's generated manifest and the VCS metadata. Full source
correspondence remains open for the test build. The locked Cargo dependency
tree across all targets includes this plugin with `--features e2e`; the normal
desktop build omits it. [Recorded source tree](https://github.com/webdriverio/desktop-mobile/tree/f5cf07da5ada8605b3bc779deac7ed5f49c469f0/packages/tauri-plugin)

On 2 December the source inventory was refreshed from all 563 locked crates.io
archives. It now includes 943 root-level notice files from 521 crate versions,
up from 630 files from 352 versions. Each of the five 2 December installers
contains all 943 verified texts. The remaining 42 archives have no matching
root-level file. The [release guide](RELEASING.md) describes how to reproduce
the checksum and text comparison and list those crates for manual review.

All five 1 December installers contain the 630 Cargo license and attribution files
recorded in the repository for 352 crate versions. Each installer contains 666 Cargo
license-file entries in total. The comparison matched the recorded texts by crate,
version and file name after normalizing line endings. The 28 November installers
had omitted the recorded texts when the build machine lacked cached crate sources.
Public release still requires a review of license coverage for all shipped dependencies.

The new-project wizard reads its template from the native core and previews the
chosen PHP and Node.js versions before creation. On Windows, four newly created
projects served HTTP concurrently with Node.js 22.23.4, Node.js 24.22.1,
PHP 8.4.27 and PHP 8.5.12. Each HTTP response reported the version recorded in
both project manifests. The local suite passed 70 core tests and 29 frontend tests.

The 27 November import dialog lets users review independent PHP and Node.js pins
before granting trust. Regression tests cover changing a pin, cancelling folder
selection, failed detection, and persistence to both StackCabin manifests. On
Windows, managed npm, pnpm and Yarn each launched Vite and served HTTP 200 on
the requested loopback port. The full desktop matrix passed. [CI run](https://github.com/Sakeerin/StackCabin/actions/runs/45942490489)

The 25 November desktop test runs two managed Node.js processes in one project.
After one exits, the test checks the surviving web process over HTTP, restarts
both processes from the project card, and stops the project after a second
partial failure. It passed on Windows x64, Ubuntu 22.04 and 24.04 x64, and
macOS 15 Intel and Apple Silicon. All 25 frontend tests passed, including
Thai controls, transition states and errors reported by the shared proxy.

The 20 November frontend increment prevents older snapshot responses from
overwriting a newer completed refresh. Stale failures cannot disconnect the UI
after a newer success; stale successes cannot overwrite a newer failure. Pending
polls do not prevent completed responses from updating the screen. Three deferred
IPC regressions cover out-of-order success/failure combinations. All 17 frontend
tests and the production TypeScript/Vite build passed locally. All 18 hosted jobs
passed on `e63c82c`, with 17 frontend and 64 core tests on each of the five CI
targets. The four new installers include the refresh fix and expire on 27 November.
The matching Windows offline bundle passed installation with eleven tools, ten
preserved projects and five databases. Ubuntu 24.04 passed startup with both the
deb and AppImage. The older producer was rejected by the installer source guard.
The new producer passed with all five shipping input hashes unchanged.
Run metadata, test logs and offline evidence are retained in
`artifacts/snapshot-ordering-20261120/`.

The 18 November project-operation increment adds four cross-platform regressions:
atomic admission and cancellation/cleanup, a paused real backup with conflicting
commands and independent work on another project, side-effect-free untrusted
start, and retry after failed preparation/start. All 64 Windows core tests and
Clippy passed locally. Native smoke additionally exercises backup/restart of a
running managed project and checks both routed and fallback HTTP responses;
database acceptance uses the same guarded query entry point as desktop IPC.
All eighteen accepted jobs passed on `9f646e0`: eleven code CI, four normal
installers, one Ubuntu 24.04 consumer and two Windows offline jobs. Complete
executed core logs confirm 64 passes on each of the five targets, with all four
new cases and four separately exercised child-fixture entries ignored by the
ordinary suite. Fourteen frontend cases, generated IPC, Clippy and desktop
E2E/lifecycle checks passed. Native smoke logs confirm backup/restart with routed
and fallback HTTP twice per target, including unreachable machine proxies.
The first Windows native job failed to connect to PHP upstream before executing
any project; only that job was retried on the same source and passed.

Both small offline evidence ZIPs independently match GitHub SHA-256 digests.
They confirm six control files, ten installation evidence files, eleven tools,
active-project backup/restart, ten preserved projects, five databases and real
MariaDB/PostgreSQL logical dump/restore through the guarded query entry point.
The full bundle was exercised on the hosted runner; it was not downloaded or
installed on the developer host. Downloads expire on 25 November.
Evidence and raw logs are retained under `artifacts/project-operations-20261118/`.
Only this increment's isolated Cargo cache was removed: 2,825 files, 489
directories and 901,020,092 bytes. Test executable/logs were retained; hashes of
all 190 tracked files remained unchanged during cleanup.

The preceding 16 November filesystem increment added four cross-platform regressions for
nested empty directories/exclusions, directory entry budgets and legacy v1 ZIPs
without directory records (including owner-unreadable modes), plus reserved-marker
rejection without changing existing project identity. All 60 Windows core tests
and Clippy passed locally. Three more
Unix regressions exercise source-file mode round trips with actual execution of
the restored script, excluded source symlinks, foreign ZIP headers carrying
privileged/symlink bits, and owner-only staging around permissive source files.
All eighteen final-source jobs passed on `9ff69ab`: eleven code CI, four normal
installers, one Ubuntu 24.04 consumer and two Windows offline jobs. Full runner
logs independently confirm 60 core passes per target and all applicable new
cases on Windows, both Ubuntu versions and native macOS ARM/Intel. The earlier
Unix estimate omitted two existing MariaDB path-alias unit tests; current totals
are taken from the complete executed core command, with four separately invoked
child-fixture entries ignored by the ordinary suite. See
`artifacts/backup-modes-20261116/VERIFIED_CORE_LOGS.json` and retained log hashes.
The initial builds on `b92a2e7`/`5aa0b95` were superseded while tightening staging,
foreign owner-unreadable modes and restore identity; their jobs are excluded from
the eighteen accepted final-source jobs. The unused
post-restore directory-size traversal was removed; no IPC types or catalog bytes
changed. Older backups lacking execute bits are readable; missing permissions
are not inferred. Both small offline evidence ZIPs independently match GitHub
digests and confirm eleven tools, ten preserved projects, five databases and real
MariaDB/PostgreSQL logical dump/restore with the new in-memory credential identity.
The full bundle was exercised in CI; no installer ran on the developer host.
Metadata, local tests/Clippy, scoped cache cleanup and acceptance are retained in
`artifacts/backup-modes-20261116/ACCEPTANCE_SUMMARY.json`. Downloads expire on
23 November. Only this task's isolated Cargo caches were removed after tests;
test executables/logs and all 189 tracked-file hashes were preserved at each cleanup.

The earlier 15 November application increment on `82475a9` added six backup regressions: streaming
growth/exact byte boundaries, control-record entry counts, rewritten settings,
manifest/total limits, real SQLite WAL snapshots and empty/excluded-only projects.
All 56 Windows core tests passed locally, including failed-backup cleanup and
retry/restore without losing original data. Small injected test budgets exercise
the production writer; no multi-gigabyte fixtures are required. The initial SQLite
fixture assertion incorrectly used main-file length while committed data remained
in WAL; it now measures SQLite's committed page count/size. All eighteen new
hosted jobs passed: eleven code CI, four fresh normal installers, the Ubuntu
24.04 consumer and both Windows offline assembly/installation jobs. All five
final core-test step records confirm success. The unchanged source guard rejected
the earlier `bec77ce` binary because application inputs changed; the fresh
installer and offline bundle both use `82475a9` with the same five shipping hashes.
Raw metadata and scoped acceptance are in `artifacts/backup-budget-20261115/`.
Both small offline evidence ZIPs independently match their GitHub digests. Their
six controls and ten installation evidence files verify eleven tools, ten
persisted projects, five databases and real MariaDB/PostgreSQL dump/restore. The
881-MB full bundle was exercised by CI; no installer ran on the developer host.
Only this increment's isolated Cargo build cache was removed: 2,812 files in 487
directories, 875,636,522 logical bytes. The test executable and all logs were
retained; hashes of all 189 tracked files remained unchanged. See
`BUILD_CACHE_CLEANUP.json` and `OFFLINE_EVIDENCE_VERIFICATION.json` in that folder.

Earlier on 15 November the GitHub API returned zero retained artifacts for both normal
installer run `42381361969` and offline run `42443747010`. Those successful runs
remain historical evidence, not current downloads. Fourteen discovery regressions
and fifteen workflow contracts passed locally; the full related Windows check
passed all 59 cases, with actionlint passing. Fresh builds on `bec77ce` passed
all eighteen jobs: eleven code CI, four normal installers, one Ubuntu 24.04
consumer and two Windows offline assembly/installation jobs. The CLI selected
all four then-current normal artifacts; both automatic and exact-run discovery passed.
The downloaded 23-MB Windows ZIP and its installer independently passed SHA-256.
An earlier three-minute download timed out and was rejected; its partial file was
hashed and removed before a bounded fifteen-minute retry succeeded. No installer
was executed on the developer host. Downloads expire on 22 November.
Raw run/job/artifact metadata, five unchanged shipping input hashes and source
compatibility are retained in `artifacts/preview-discovery-20261115/` with
`ACCEPTANCE_SUMMARY.json`, `CLI_DISCOVERY.json` and the downloaded ZIP receipts.
The six-file small offline evidence ZIP matches the full bundle's GitHub ZIP
digest and includes the independently checked Windows availability report. The
881-MB offline bundle was exercised by CI, not downloaded to the developer host.

Hosted verification now uses macOS 15 ARM/Intel after the macOS 14 image's
retirement. Rosetta remains an explicit x64 compatibility check on ARM hosts;
Intel hosts always select x64 installer artifacts. Fifteen workflow-contract checks
cover platform selection and kit/desktop/upgrade artifact wiring. CI also runs
checksum-pinned actionlint 1.7.12 and rejects retired hosted runner labels.
QA build/upgrade workflows require an explicit producer `source_run` instead of
expired hardcoded IDs. Windows offline/upgrade and Linux coexistence inputs also
require explicit current producer selections. The four Linux packages were rebuilt
on 4 November: all eight build/integration/Ubuntu 24.04 jobs passed. Their source
bundles and final library/license bytes were independently rechecked locally.
The eight macOS packages retain the reviewed 2 November producers, with measured
minimum OS versions at most 14.0. CI selections
live in `.github/native-test-builds.json`, outside desktop resources. Temporary
QA catalog signing requires a passed relocation probe for the exact version and
the reviewed publisher source bytes. Twelve native-stack regression tests cover
corrupt/substituted archives, missing provenance and incompatible macOS baselines.

The 4 December normal installers and Windows offline bundle use `66f1b5d`.
The [4 December Windows VM kit](https://github.com/Sakeerin/StackCabin/actions/runs/47350239940/artifacts/15850745033)
pairs with the [Windows installer](https://github.com/Sakeerin/StackCabin/actions/runs/47301937841/artifacts/15824313873)
and [offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/47309524781/artifacts/15827998289)
from that source. All three downloads expire on 11 December 2026. The kit ZIP
has SHA-256 `b17b430f6ed69f1ae437a52bb8f438b702678e575509621761ff47e0b6427958`.
Local copies of all three ZIPs matched their GitHub artifact digests. The
installer EXE in both distributions matched the kit's checksum; all 25
offline manifest entries passed size and SHA-256 checks against the manifest
identified by the hosted verification receipt.
On the hosted Windows runner the portable wrapper ran as a standard user,
served five projects with their selected runtimes and verified MariaDB and
PostgreSQL dump/restore. The [VM guide](VM_ACCEPTANCE.md) describes how to
pair the files and run the checks on a clean desktop.
They retain exact-byte recovery of the pinned CA archive and the file-backed
startup probes from `c763b6d`. The earlier release-tool increment added packaging
admission; the 7 November publisher-refresh and runtime-pack increments hardened
metadata preservation and offline assembly; the 8 November increment bounded
streamed downloads. The first 15 November increment added artifact availability
before consumption; the 15 November application increment aligned backup creation
with restore limits and retains the root for empty/excluded-only projects. The
16 November increment restores Unix source-file modes and empty child directories
and carries restore identity directly in memory.
The 18 November increment excludes overlapping commands per project until cleanup
and checks trust before database startup or port changes.
The independently reviewed native catalog handoff retains source `37ab4e5`.
The reviewed native selection is
`76955fa`; the historical Unix QA desktops below retain their earlier producers.
The app retains the same signed development catalog and reports
the metadata path and SQLite extended error code on initialization failure.
Its resource set excludes the unused CI selection file. The 6 November source/catalog
compatibility check is retained in
`artifacts/release-catalog-20261106/installer-source-compatibility.json`. The macOS 14
execution rows below explicitly concern the earlier `2b3836e` installers.
That compatibility report binds assembly `2b25154` to the 6 November installer.
The later publisher-builder script change is outside the source guard's closed
allowlist. It correctly rejected reuse of the `c763b6d` producer; fresh normal
installers from `300dc74` were built before the new offline bundle. The guard
remains unchanged. The 7 November compatibility and all five input hashes are retained
in `artifacts/offline-pack-20261107/installer-source-compatibility.json`.
The streaming-only packaging increment is within the unchanged closed allowlist;
its compatibility check is retained under `artifacts/runtime-streaming-20261108/`.
The first 15 November compatibility is in
`artifacts/preview-discovery-20261115/INSTALLER_SOURCE_COMPATIBILITY.json`.
The later 15 November compatibility is in
`artifacts/backup-budget-20261115/INSTALLER_SOURCE_COMPATIBILITY.json`.
Current compatibility is in
`artifacts/backup-modes-20261116/INSTALLER_SOURCE_COMPATIBILITY.json`.
The current source and all five unchanged catalog/prerequisite hashes are bound in
`artifacts/project-operations-20261118/INSTALLER_SOURCE_COMPATIBILITY.json`.
The [8 November report](https://github.com/Sakeerin/StackCabin/blob/3c11645559887ec57ccc6bbeb47a53d9c659147a/docs/IMPLEMENTATION_STATUS.md)
retains its earlier run-specific verification counts and download history.

| Check                        | Latest evidence and scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cross-platform CI | [All 11 jobs](https://github.com/Sakeerin/StackCabin/actions/runs/53216151136) passed on `98e91e7`, the same commit as the 2 January installers. Code CI used macOS 26 on ARM. Packaging used macOS 15 runners. |
| Preview downloads | Windows passed 24 Python checks for archive verification and VM pairing. During the 2 January download a TLS timeout occurred before GitHub returned an HTTP status. The downloader now retries that range up to twice, suppresses signed redirect URLs and keeps rejecting invalid ranges immediately. The Windows ZIP resumed successfully. |
| Core/frontend | Windows passed 51 frontend and 92 core tests (five excluded by default), the production frontend build, formatting and core Clippy. |
| Desktop | Thirteen desktop cases and lifecycle checks passed on Windows, both Ubuntu versions and both macOS architectures. Each platform persisted the exact multiline environment value without changing trust. The OS picker and tray pointer interaction still require manual checks. |
| Native tools | A fresh workspace verified and installed nine exported archives in one offline batch on Windows and seven on each of Ubuntu 22.04/24.04, macOS Intel and Apple Silicon. Each host passed project HTTP, restart and shutdown checks. These transfer tests exclude database packages and Unix PHP. |
| Native transfer checks       | [41803437796](https://github.com/Sakeerin/StackCabin/actions/runs/41803437796): all 109 candidate files passed the retained manifest pin; 40 small evidence files passed 39 checksum records and match independent local assembly. Thirteen corruption/redirect/timeout/cancellation regressions passed on each code-CI target. Full public StackCabin URL verification remains pending publication.                                                                                                               |
| Unsigned catalog handoff     | [41810673728](https://github.com/Sakeerin/StackCabin/actions/runs/41810673728): the nine-file proposal preserves all 32 signed base entries and adds twelve native records. Both small ZIP digests, eight handoff file hashes, 39 evidence checksums and the 109-file candidate inventory passed independent comparison. The proposal remains review-only; an actual unpublished URL returned HTTP 404 without creating a hosted handoff.                                                                          |
| Catalog signature checks     | [41958236096](https://github.com/Sakeerin/StackCabin/actions/runs/41958236096): fifteen signing regressions passed on all five code targets using ephemeral keys and synthetic transfer fixtures. They cover exact-byte preservation, separate trust pins, corrupted/incomplete handoffs, wrong keys, CLI secret handling, read-only preflight and destination races. The real retained review-only handoff was rejected before any key access or output creation. No production catalog was signed.               |
| Normal installers | [All four packaging and startup jobs](https://github.com/Sakeerin/StackCabin/actions/runs/53216168074) passed on `98e91e7`. Windows passed ten consecutive starts, each with fresh metadata. |
| Ubuntu 24.04 | The [hosted runner](https://github.com/Sakeerin/StackCabin/actions/runs/53218042650) installed the 2 January Ubuntu 22.04 deb and launched both the installed app and the AppImage. |
| macOS 15 disk images | Both the [Intel](https://github.com/Sakeerin/StackCabin/actions/runs/53218046782) and [Apple Silicon](https://github.com/Sakeerin/StackCabin/actions/runs/53218053828) runners mounted their 2 January DMGs and opened the installed app. |
| Reviewed Linux packages      | PHP [8.4](https://github.com/Sakeerin/StackCabin/actions/runs/41796142648)/[8.5](https://github.com/Sakeerin/StackCabin/actions/runs/41796146248), [MariaDB](https://github.com/Sakeerin/StackCabin/actions/runs/41765946994) and [PostgreSQL](https://github.com/Sakeerin/StackCabin/actions/runs/41765727571): all eight jobs passed on Ubuntu 22.04/24.04. The four archives retain 139 library records with exact source/license evidence; 42 source bundles cover 41 distinct Ubuntu source-package versions. |
| Reviewed macOS packages      | The 2 November PHP [8.4](https://github.com/Sakeerin/StackCabin/actions/runs/41382380346)/[8.5](https://github.com/Sakeerin/StackCabin/actions/runs/41382383140), [MariaDB](https://github.com/Sakeerin/StackCabin/actions/runs/41382386213) and [PostgreSQL](https://github.com/Sakeerin/StackCabin/actions/runs/41382389092) ARM/Intel packages remain selected. Their source-built runtimes and bundled libraries measured at most 14.0.                                                                        |
| Combined Unix stack          | [41798068081](https://github.com/Sakeerin/StackCabin/actions/runs/41798068081): the new Linux packages passed both Ubuntu versions with eleven tools, five simultaneous web projects and both database dump/restores. The unchanged macOS packages retain [41387839639](https://github.com/Sakeerin/StackCabin/actions/runs/41387839639), including native ARM/Intel and Rosetta checks and extracted release harnesses.                                                                                           |
| Unix QA desktop              | [41389144691](https://github.com/Sakeerin/StackCabin/actions/runs/41389144691): all three desktop/runtime/database E2E and packaging jobs passed. QA installers exclude E2E plugins and retain a separate identity. [41391205967](https://github.com/Sakeerin/StackCabin/actions/runs/41391205967) verified Ubuntu 24.04 deb/AppImage startup and coexistence without changing the normal executable.                                                                                                              |
| Unix upgrades                | [Default](https://github.com/Sakeerin/StackCabin/actions/runs/41390907584) and [custom](https://github.com/Sakeerin/StackCabin/actions/runs/41390910274) data locations: all six jobs passed on Ubuntu 22.04, native macOS 15 ARM and Intel. Real previous QA 0.1.0 installers were replaced with unpublished 0.1.1 candidates while preserving ten projects, five databases, eleven tools and 78 hashes per fixture.                                                                                              |
| Earlier macOS 14 ARM         | [41270976722](https://github.com/Sakeerin/StackCabin/actions/runs/41270976722): the `2b3836e` ARM DMG passed checksums, mount/copy, dependency/minimum-OS checks and startup on macOS 14.8.9.                                                                                                                                                                                                                                                                                                                      |
| Earlier macOS 14 x64         | [41270979416](https://github.com/Sakeerin/StackCabin/actions/runs/41270979416): the `2b3836e` Intel DMG passed those checks through Rosetta on the ARM runner. Current installers and native Intel macOS 14 still need maintained-machine acceptance.                                                                                                                                                                                                                                                              |
| Actual disk exhaustion       | [41209951170](https://github.com/Sakeerin/StackCabin/actions/runs/41209951170), Ubuntu 24.04: bounded 32 MiB tmpfs produced real ENOSPC for settings writes and runtime extraction; old data survived, staging was cleaned, and retries succeeded after freeing owned space.                                                                                                                                                                                                                                       |
| Windows offline installation | The [hosted Windows run](https://github.com/Sakeerin/StackCabin/actions/runs/53119285208) installed the `08e1aaa` bundle to a path containing Thai text and spaces, verified 11 runtime files, tested MariaDB and PostgreSQL dump/restore, and reopened ten projects and five databases as a standard user. |

Six atomic-write regressions exercise released/persistent Windows sharing locks,
read-only files, failed publication cleanup, Thai/space paths and complete reads
during replacement. The disk-full probe retains the native I/O error code rather
than weakening its ENOSPC assertion.

The prebuilt Linux kits also passed with only loopback networking inside isolated
network namespaces on [Ubuntu 22.04](https://github.com/Sakeerin/StackCabin/actions/runs/41389157621)
and [24.04](https://github.com/Sakeerin/StackCabin/actions/runs/41389160575), as an
ordinary user. Three independent native Intel kit repeats passed:
[41389148214](https://github.com/Sakeerin/StackCabin/actions/runs/41389148214),
[41389151417](https://github.com/Sakeerin/StackCabin/actions/runs/41389151417) and
[41389154642](https://github.com/Sakeerin/StackCabin/actions/runs/41389154642).

Two earlier attempts are retained as intermittent findings. The first combined
run [41386358538](https://github.com/Sakeerin/StackCabin/actions/runs/41386358538)
had one native Intel HTTP recheck timeout after successful web/database checks.
Windows [41386419016](https://github.com/Sakeerin/StackCabin/actions/runs/41386419016)
had one default-data candidate startup report SQLite readonly; its preceding
HTTP/SQL/data checks passed. Their causes are unconfirmed. Bounded live Caddy/
process/raw-HTTP diagnostics and non-mutating Windows file-access diagnostics
were added without relaxing assertions. The subsequent full native suite,
three Intel repeats and twenty Windows candidate startups passed. A local real
Rust Store stress probe also passed 1,000 reopen/migrations alongside 5,530
read-only checks from a separate process. Keep both observations in VM soak work.

The 3 November normal installer attempt
[41563800420](https://github.com/Sakeerin/StackCabin/actions/runs/41563800420)
adds a third observation: Windows NSIS/prerequisite installation succeeded but
fresh metadata readiness timed out after 45 seconds. The three Unix packaging
jobs and all eleven code-CI jobs passed. The timeout's cause is unconfirmed.
Failure-only file/process/SQLite diagnostics now retain bounded application
output. The harness uses file-backed stdout/stderr to prevent an unread output
pipe from blocking startup; a real child emitting 512 KiB before creating metadata
regresses that separate harness defect. Assertions retain the 45-second deadline.
Normal Windows installer checks now require ten consecutive fresh-metadata starts.
The same failed-run installer then passed all ten fresh starts in
[41565485124](https://github.com/Sakeerin/StackCabin/actions/runs/41565485124)
with the updated probe. This does not establish the original timeout's cause.

The migrated managed-tool workflow passed on native ARM
[41379324406](https://github.com/Sakeerin/StackCabin/actions/runs/41379324406),
x64 through Rosetta
[41379327016](https://github.com/Sakeerin/StackCabin/actions/runs/41379327016),
and native Intel
[41379329653](https://github.com/Sakeerin/StackCabin/actions/runs/41379329653).
Each ran npm/pnpm/Yarn with managed Node 22/24 and kept all three static/Node
projects reachable. The native Intel installer check
[41379332348](https://github.com/Sakeerin/StackCabin/actions/runs/41379332348)
used the default `arch=arm64` dispatch value, correctly downloaded the x64 DMG,
verified it and started the normal app on the Intel host. Its compatibility step
does not use Rosetta on native Intel. Logs/metadata are retained under
`artifacts/hosted-runners-20261102/`.

Lifecycle coverage includes native close/restore, close without tray, abrupt
app termination and repeated Quit while accepted work is pending. Owned process
trees stop while an unrelated HTTP server stays healthy. Real owner-crash tests
bypass Rust destructors and verify descendant exit and closed ports.

Eight local Windows acceptance safeguards, eight workflow contracts and
checksum-pinned actionlint passed. The source policy still requires new normal
installers for changed application inputs; no source-policy exception was added
for this rebuild. All five current downloaded installer files matched their
published checksums.

## Windows installation and upgrade

The [2 January 2027 offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/53218034449)
and [VM acceptance tool](https://github.com/Sakeerin/StackCabin/actions/runs/53218038934)
passed on hosted Windows using installer run `53216168074` from `98e91e7`.
The standard-user installation used a system-only PATH and unreachable proxy.
It verified eleven tools and both server database dump/restore flows, then
reopened ten projects and five existing databases. The hosted reports in
`artifacts/offline-windows-53218034449/` retain the source, manifest hash and
installation checks. The runner already had WebView2 and Visual C++ installed.
Clean-machine acceptance is pending.

The [1 January 2027 offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/53119285208)
and [VM acceptance tool](https://github.com/Sakeerin/StackCabin/actions/runs/53119295197)
both passed hosted verification against installer run `53117696931` from
`08e1aaa`. The [VM guide](VM_ACCEPTANCE.md#windows-runtime-test-kit) includes
the matching fetch command. Clean-machine acceptance remains pending.

The [31 December offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/52887175396)
and [VM acceptance tool](https://github.com/Sakeerin/StackCabin/actions/runs/52887179312)
use installer run `52885201413` from `bddbf6e`. The hosted runner verified
the installed catalog and reopened the original metadata. WebView2 and Visual
C++ were already present.
Local verification of `artifacts/windows-vm-kit-20261231/` matched all three
GitHub digests, both installer copies, the acceptance executable and the
hosted reports in `artifacts/offline-windows-52887175396/`. All five normal
installers are retained in `artifacts/development-installers-52885201413/`.

For the earlier 28 December build (`9f73219`), the
[offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/52320549972)
and [VM tool](https://github.com/Sakeerin/StackCabin/actions/runs/52321472423)
use installer run `52314996965`.
Local verification of `artifacts/windows-vm-kit-20261228/` matched all
three archive digests, both installer copies, the acceptance executable
and the reports in `artifacts/offline-windows-52320549972/`. Five normal
installers are retained in `artifacts/development-installers-52314996965/`.
Clean-machine acceptance remains pending.

On 25 December, the [Windows installer retest](https://github.com/Sakeerin/StackCabin/actions/runs/51711480796)
used the unchanged 24 December installer and the `a2e6216` probe. All ten
fresh starts passed. In every run the WebView2 browser was still running
when the probe terminated the host. The browser exited 203–969 ms after
the wait began. These measurements cover test teardown only. They do not
establish the cause of the 24 December error. Tray interaction still needs
desktop testing.

The [Windows upgrade retest](https://github.com/Sakeerin/StackCabin/actions/runs/51711468007)
passed both data locations on the first attempt. Each job ran one baseline
launch and ten consecutive candidate launches. All 22 observed browsers
were still running when the probe first checked after host exit. They exited
within 172–938 ms. Both jobs preserved ten projects, five databases, eleven
tools, settings and 79 file hashes. See [upgrade evidence](UPGRADE_ACCEPTANCE.md#windows-nsis-acceptance).

The [24 December upgrade run](https://github.com/Sakeerin/StackCabin/actions/runs/51553393338)
upgraded the 22 December installer to an unpublished 0.1.1 candidate from
`6311f90`. The default directory passed on the first attempt. On the custom
path, launch 8 of 10 failed while creating WebView2 with HRESULT 0x800700AA
(resource in use). The metadata probe observed ten projects and no SQLite
error. The cause remains unconfirmed. The repeated custom job passed all ten
launches with the original checks unchanged. Both passing logs and baselines
are in `artifacts/upgrade-evidence-51553393338/`.

The [24 December offline installer](https://github.com/Sakeerin/StackCabin/actions/runs/51555183795)
and [VM harness](https://github.com/Sakeerin/StackCabin/actions/runs/51555593152)
use installer run `51553359962`. The hosted installation checked all eleven
archives before installing, served five projects concurrently, backed up and
restored MariaDB and PostgreSQL, and verified persistence with the network proxy
unreachable. The manifest SHA-256 is
`195df9ab6ba1387fdb57b88cd7b5a0e122e2840ffa5b42dd10ccfad963b2f2b5`.
WebView2 and Visual C++ were already installed on this runner.

The three original ZIPs are retained in `artifacts/windows-vm-kit-20261224/`.
Local verification matched all three GitHub digests, the installer in the bundle,
the runtime files and the reports under `artifacts/offline-windows-51555183795/`.
The 963,258,358-byte offline ZIP was assembled from 115 HTTP ranges. A separate
three-range download of the installer ZIP matched the ordinary download byte
for byte. Twelve verifier tests passed, including interrupted transfers, damaged
cached chunks and a final digest mismatch. Clean desktop acceptance is pending.

On 22 December the [Windows upgrade checks](https://github.com/Sakeerin/StackCabin/actions/runs/51018943044)
installed the 19 December preview (`41123eb`) and then an unpublished 0.1.1
candidate built from `dbc0188`. Both the default data directory and a custom
path containing Thai characters and spaces passed. After ten candidate launches
per directory, the checks verified ten projects, five databases, eleven tools,
settings and 79 file hashes per fixture. The logs also record MariaDB and
PostgreSQL dump and restore checks. The logs and baselines are retained locally
in `artifacts/upgrade-evidence-51018943044/`. The [21 December checks](https://github.com/Sakeerin/StackCabin/actions/runs/50762303472)
previously covered the upgrade from `e1f14a9` to `fbc649c`. Clean Windows 10
and Windows 11 desktop acceptance remains pending.

The [22 December offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/51017999924)
and [VM test kit](https://github.com/Sakeerin/StackCabin/actions/runs/51018002805)
use installer run `51012822990` from `dbc0188`. Assembly used the same commit.
The hosted build and installation reports agree on manifest SHA-256
`a128e0dc0df69bfc2749adb6816e3f045b24d3f77467106149f3629cfb0b002f`.
The standard-user kit check served five projects concurrently and completed
MariaDB and PostgreSQL dump and restore. The installation job verified all
eleven tools and reopened the existing ten-project workspace. The runner already
had WebView2 and Visual C++ installed. Clean-machine acceptance is pending.

The first 21 December packaging attempt stopped at the Microsoft signature check for
Visual C++. A retry at the same commit passed all checks. The first log
did not identify the cause. Starting at `fbc649c`, the bundler checks the
Visual C++ SHA-256 before caching a download and records the signature status,
publisher match, size and SHA-256 on signature failure.

The [VM kit verifier](VM_ACCEPTANCE.md#windows-runtime-test-kit) can fetch
the three archives with `--fetch KIT_RUN OFFLINE_RUN` or check retained ZIPs
without network access. Pass `--evidence` to match hosted reports to the ZIPs.
The verifier checks the packaging receipt, assembly source, manifest, installed catalog, runtime
count, prerequisite results and persistence status. It rejects reports that
claim clean-machine acceptance from a hosted job. The original three-ZIP check
remains available without the reports.

On the preparation machine, all three ZIPs in `artifacts/windows-vm-kit-20261222/`
matched the GitHub SHA-256 digests and the Thai quickstart. Both installer copies,
the acceptance executable and all 25 listed offline files passed verification.
The hosted reports in `artifacts/offline-windows-51017999924/` matched that set.
The earlier verifier test accepted both the 18 and 21 December sets with their
own reports and rejected both combinations of swapped reports.

A second preparation test reused only the large offline ZIP, fetched the
remaining two ZIPs from GitHub and reproduced all three independently recorded
digests. The [bundler checks](https://github.com/Sakeerin/StackCabin/actions/runs/50762051172)
and [VM download checks](https://github.com/Sakeerin/StackCabin/actions/runs/50764202463)
each passed all eleven CI jobs. Local Windows runs passed 33 installer and
packaging tests and nine VM archive tests.

The [9 December offline ZIP](https://github.com/Sakeerin/StackCabin/actions/runs/48237721654/artifacts/16252566708)
installed through its own wrapper at a Thai/spaced path. Its GitHub artifact and
producer receipt record SHA-256 `8362fadfbb922a4d6e39d1f7191f57df4392ac7e88a43fb2c7bb7ca865f3bcac`.
The preflight installer hash matched the retained 8 December Windows EXE. The
installation report identifies the same installer source and bundle manifest as
the packaging report. Both reports are retained in `artifacts/offline-windows-48237721654/`.
The [matching Windows VM acceptance tool](https://github.com/Sakeerin/StackCabin/actions/runs/48328741752/artifacts/16297892526)
was built from the installer's source, `a47e979`. Its wrapper passed on a hosted
Windows runner under a standard-user token with offline runtimes. It served five
projects concurrently and tested SQL reads, writes, dumps and restores for
MariaDB and PostgreSQL. [Test run](https://github.com/Sakeerin/StackCabin/actions/runs/48328741752)

The three ZIPs retained in `artifacts/windows-vm-kit-20261209/` match their
GitHub artifact digests. The preparation machine reused matching local payload
bytes for the offline ZIP and verified the entire archive against GitHub's
SHA-256. All 25 offline manifest entries passed size and checksum verification.
The kit verifier matched the acceptance executable and both installer copies
to installer run `48011281631`.

The installed catalog, signature and trust root matched the bundle. Eleven tools
came from its archives with system-only PATH and unreachable online proxies.
Static, Node 22/24 and PHP 8.4/8.5 stayed reachable concurrently; npm/pnpm/Yarn
ran against both Node branches. MariaDB/PostgreSQL provision, SQL read/write,
logical dump and restore passed.

The installed normal app opened the populated metadata database. Ten projects,
five database bindings, eleven tools and 79 file hashes retained identities,
settings, trust, runtime pins, source files and backups under the restricted
standard-user token. The runner was `win25-vs2026`, Windows build 26100, with
Microsoft prerequisites already installed and network interfaces enabled.
This establishes hosted installation/preservation rather than fresh-OS or
physically disconnected-machine certification.

On 9 December, both data locations passed the upgrade from the distributed
0.1.0 installer to an unpublished 0.1.1 candidate built from the same source,
`a47e979`. Each job verified ten consecutive candidate starts, then compared
ten projects, five databases, eleven tools and 79 file hashes with its baseline.
The logs and baselines are retained in `artifacts/upgrade-evidence-48237745181/`.
[Hosted upgrade results](https://github.com/Sakeerin/StackCabin/actions/runs/48237745181)

Both earlier Windows upgrade jobs passed in
[41390154940](https://github.com/Sakeerin/StackCabin/actions/runs/41390154940).
It uses previous normal source `2b3836e` from installer run `41209952479` and an
unpublished 0.1.1 test candidate from source `57c61a4`. The distributed version
remains 0.1.0. Separate hosted jobs verified the physical default application-data
directory and a custom Thai/spaced directory. Both old/new installed apps held
the original metadata database open; all ten projects, five databases, eleven
tools and 78 file hashes remained valid, including real HTTP/runtime versions
and existing SQL rows. The core harness performs HTTP/SQL verification; packaged
apps are checked for real startup and metadata-file use. Default mode also proved
that both apps resolve Windows' real application-data directory without an
override. See [upgrade scope](UPGRADE_ACCEPTANCE.md).
Each mode required ten consecutive successful post-upgrade candidate starts;
any failed launch would stop the job. All twenty passed before final core checks.
The wrapper explicitly selects all four PHP/Node branches despite an intentionally
unsupported inherited filter, then restores the caller's environment. Curated
transcripts/baselines are in `artifacts/native-refresh-20261102/windows-soak/`.

## Downloads and retained evidence

For current downloads, see the normal installers in the verification table above.
The historical 8 November `development-installers-*` artifacts from
[42381361969](https://github.com/Sakeerin/StackCabin/actions/runs/42381361969)
have expired. Those four successful producer jobs built five
package files from `300dc74` and verified installed Windows/deb and macOS bundle
startup. The new installer ZIPs were not downloaded again locally.

The matching 8 November Windows offline ZIP is in
[42443747010](https://github.com/Sakeerin/StackCabin/actions/runs/42443747010),
881,232,726 bytes, SHA-256
`e9c32f3123d46a5d83b4b08764340020e57ce96f0382f1b60d59ca870829abeb`.
The small verification ZIP was downloaded and checked against GitHub's digest;
all five JSON files passed source/preflight/receipt comparison, including eleven
runtimes and the unchanged five catalog/prerequisite hashes. Its full bundle
receipt matches GitHub metadata; the large ZIP was not downloaded locally. Both
the package and actual hosted installation jobs passed. Evidence is retained in
`artifacts/runtime-streaming-20261108/` with seven-day Actions retention. Its
application producer remains `300dc74`; the packaging source is `b3c68af`.

The earlier 4 November files from
[41765896134](https://github.com/Sakeerin/StackCabin/actions/runs/41765896134)
were downloaded and matched their checksums locally. That Windows NSIS is
23,018,543 bytes, SHA-256
`a5663cad6f933f1647abd529dc9ed16005f24371f8c8bb8240de553e1b0683a3`.

The earlier 4 November `development-offline-windows-x64` ZIP is in
[41796262008](https://github.com/Sakeerin/StackCabin/actions/runs/41796262008),
881,311,081 bytes, SHA-256
`00dab3f98c174fcafe179dfdd494672f2f1f0414d3e515dee44028473b07b4fc`.
Its receipt matched GitHub artifact metadata; the full ZIP was not downloaded
locally. The installed normal executable SHA-256 is
`f8dc19c6ae30267ee01c27b32cbfc84984be441cd3f684842dce35d3d4213c6b`.
These development artifacts have seven-day retention.

Download current Unix offline desktops from
[41389144691](https://github.com/Sakeerin/StackCabin/actions/runs/41389144691);
the [QA guide](QA_DESKTOP.md) identifies their three artifacts and source commits.

Local logs and metadata are ignored under `artifacts/`. The 2 November
`native-refresh-20261102/ACCEPTANCE_SUMMARY.json` binds **56 successful jobs in
19 canonical runs**, twelve verified runtime/source pairs and nine preservation
baselines to the exact commits and hashes. Earlier failed attempts remain separate
in the report; they are not counted as successful runs. Earlier installer bytes
and checksums are retained in `development-installers-41765896134/`. The local
offline folder passed read-only verification of 25 files, eleven runtimes and
Microsoft signature/version checks with the new installer, without executing it.
Prior runner, macOS 14, disk-full and upgrade evidence remains in
`hosted-runners-20261102/`, `baseline-upgrade-20261101/` and `atomic-write-20261031/`.

The 3 November `native-release-review-20261103/ACCEPTANCE_SUMMARY.json` binds **31
successful jobs in seven canonical runs** to the exact source commits, reviewed
native candidate, that day's normal installers and Windows offline ZIP. It retains
the failed Windows readiness attempt separately; its three successful Unix jobs
are not included in that total. Both the old-installer reproduction and the new
Windows installer passed ten consecutive fresh metadata starts. The new offline
installation preserved ten projects, five databases, eleven tools and 78 file
hashes. The local offline folder was refreshed and passed `-CheckOnly` without
executing its installers. The large candidate/offline ZIP digests come from
GitHub metadata/receipts; those ZIPs were not downloaded again locally.

The 4 November `linux-sources-20261104/ACCEPTANCE_SUMMARY.json` binds **29
successful jobs in ten canonical runs** to exact producer commits, four rebuilt
Linux packages, the twelve-runtime candidate, five current normal installers and
the Windows offline pack. All four downloaded Linux source/library inventories
passed independent checks. The candidate contains 109 files and sixty unique
source archives; all 108 checksum records passed locally and in hosted preparation.
Earlier failed attempts remain separate and do not count toward that total.

The follow-up `native-transfer-review-20261104/ACCEPTANCE_SUMMARY.json` binds
**twelve successful jobs in two runs** to source `9dee7f3`: the eleven-job code CI
and one native preparation job. The new thirteen verifier cases passed on all five
CI targets, alongside eleven workflow contracts. Forty small review files passed
all 39 evidence checksums. The independently assembled 109-file candidate matches
the manifest pin retained by the hosted preparation; its ZIP receipt matches GitHub
metadata without downloading that large ZIP again. The small review artifact is
[available here](https://github.com/Sakeerin/StackCabin/actions/runs/41803437796/artifacts/13308687671),
127,774 ZIP bytes with seven-day retention.

The current `catalog-handoff-20261104/ACCEPTANCE_SUMMARY.json` binds **twelve
successful jobs in two runs** to source `37ab4e5`: full code CI and unsigned native
preparation. Eleven new proposal regressions passed on all five CI targets,
alongside twelve workflow contracts; all 63 related local release/helper cases
passed. The nine-file proposal preserves the signed 32-entry base and adds twelve
native entries. Both downloaded small ZIP digests, eight handoff file hashes,
39 evidence checksums and the 109-file candidate inventory passed independent
comparison. The [proposal ZIP](https://github.com/Sakeerin/StackCabin/actions/runs/41810673728/artifacts/13311399496)
is 38,834 bytes with seven-day retention. It remains unsigned and review-only;
an actual unpublished native URL failed with HTTP 404 before any hosted handoff
was created. Production keys, baseline acceptance and public hosting remain open.

The earlier `catalog-signing-20261105/ACCEPTANCE_SUMMARY.json` binds **eleven
successful code-CI jobs** to source `048c052`. All fifteen signing regressions
passed on five targets, along with thirteen workflow contracts; all 79 related
local helper cases passed. Real CLI tests use an allowlisted environment and
ephemeral keys. Exact catalog bytes, trust pins, immutable metadata, complete byte
inventories, safe destinations and key-error redaction are covered. The original
review-only proposal was independently pinned from its verified ZIP and correctly
rejected before private-key access. The shipping catalog and all five installer
catalog/prerequisite inputs remain byte-identical to normal installer source
`7097c79`. Production signing was not performed; the current native URLs still
await publication and complete hosted verification.

On 6 November the read-only packaging gate added twelve regression cases; all
92 related local cases and actionlint passed. It requires separately retained
signing-receipt and production public-key file hashes, verifies the exact four
signing outputs and rejects the known development identity before build admission.
The release workflow defaults to catalog-only verification and repeats the checks
in every packaging checkout before build tools or certificate access. Test base
catalogs are now synthetic and independent of shipping catalog/key promotion.
No production receipt, signature, installer or publication was created by these
tests. All eleven code-CI jobs passed on `c763b6d`, including the twelve new
catalog cases on all five targets and fourteen workflow contracts. The real
[release preflight rejection](https://github.com/Sakeerin/StackCabin/actions/runs/42163322680)
used the unchanged verifier/workflow from `cb4bc1d`: a known development public
key and an explicit all-zero placeholder receipt pin failed before packaging;
the package job had no steps. This expected failure is separate from successful
code CI and does not constitute production approval.

The first code run for this increment found a real upstream CA change: Windows
native-smoke rejected `cacert.pem` with a SHA-256 mismatch. The official dated
20 October archive was independently downloaded and exactly matches the signed
200,116-byte record on all four targets. Native/offline download selection now
uses that historical copy for the exact legacy identity, preserving mandatory
checksum validation and the signed shipping catalog. Forty-one related catalog,
source-compatibility and offline preflight cases passed locally. Fresh normal
installers from `c763b6d` passed all four packaging jobs; the earlier `7097c79`
packages do not contain the recovery. The unchanged source guard rejected reusing
that earlier installer. Its earlier byte-compatibility report applies only to
the CI-tool-only `cb4bc1d` increment and is retained as
`release-catalog-20261106/pre-recovery-installer-source-compatibility.json`.

The 6 November `release-catalog-20261106/ACCEPTANCE_SUMMARY.json` binds **18
successful jobs** to application source `c763b6d`: eleven code-CI, four normal
installer, one Ubuntu 24.04 verification and two Windows offline jobs. The 92
local release cases and 41 catalog/offline/source cases passed. The actual dated
CA transport matched every legacy signed record; fresh normal installers and the
offline installation retained all five unchanged catalog/prerequisite inputs.
The independently checked five-file offline evidence also matches the full ZIP
receipt to GitHub metadata. The earlier `cb4bc1d` run retains its Windows CA
mismatch and subsequent cancellation separately; no failed/cancelled job is
counted in the 18. The expected release-gate failure also remains separate and
explicitly used no production identity or installer certificate. These results
do not close public hosting, source/license approval or clean-machine gates.

On 7 November, fifteen publisher-refresh regressions and the existing catalog
and workflow cases passed locally (forty total). All eleven jobs in
[42376648599](https://github.com/Sakeerin/StackCabin/actions/runs/42376648599)
passed on source `cf75cc4`, including the fifteen new cases on all five code
targets. `catalog-refresh-20261107/ACCEPTANCE_SUMMARY.json` retains the exact
source/builder hashes, run/job identities and shipping hashes. Real CLI cases use copied
workspaces, mock transports and ephemeral signing keys; no operator key is
inherited. The read-only real transport check matched current curl bytes to the
5 November dated archive, proposed four new CA records and preserved all 32 base
records. A replay of the real 20 October archive preserved every legacy CA field.
All five shipping catalog/prerequisite hashes remain unchanged. This is publisher
resolution evidence, with no catalog signature, shipping update or trust-policy
approval. It is retained in `artifacts/catalog-refresh-20261107/`.

On 7 November runtime-pack assembly gained staged verification and exclusive
output creation. It refuses existing folders, supports cache-only `--offline`
assembly, checks final copies again and writes a scoped completion receipt last.
Its cleanup removes only owned partial files with matching identities. Twenty
new regressions and 55 related catalog, workflow, source and Windows packaging
cases passed locally, with actionlint. A real cache-only CLI run verified all 11
Windows archives (621,294,545 bytes), rejected overwrite and preserved 28 original
inputs, without installing software. The new receipt covers catalog/archive
bytes only and does not approve a production release. Evidence is retained in
`artifacts/offline-pack-20261107/`. All eighteen hosted jobs passed on `300dc74`:
eleven code-CI, four normal installer, one Ubuntu 24.04 package check and two
Windows offline assembly/installation jobs. The small five-file evidence ZIP
passed independent digest, source and full-bundle receipt checks. The generated
local test pack was then removed: seventeen files, 621,326,424 bytes. Its receipt
and audit inventory were retained; all 28 original inputs were rechecked unchanged.

On 8 November the network path of offline pack assembly was converted to streamed
writes. Thirteen transport and two builder integration cases cover backpressure,
unknown/declared sizes, encoding, safe redirects, pinned PHP recovery, cancellation
and deadlines. A 384-MiB synthetic stream stays within the regression's 96-MiB RSS
growth allowance in an isolated process with a 32-MiB JS heap. All ninety related
local cases and actionlint passed. All eleven code-CI jobs passed on `b3c68af` in
[42443718418](https://github.com/Sakeerin/StackCabin/actions/runs/42443718418),
and both streamed offline assembly/installation jobs passed in
[42443747010](https://github.com/Sakeerin/StackCabin/actions/runs/42443747010).
These are thirteen new successful jobs, reusing the verified `300dc74` normal
installer under the unchanged source guard. No app/runtime catalog bytes changed.
The real CA and Composer archives passed local streamed hash checks. Full runner
logs independently verify 13 transport and 22 pack passes with zero failures/skips
on every code target and in offline assembly, resolving nonfinal/missing API step
records without modifying that raw metadata. Evidence and log hashes are retained
in `artifacts/runtime-streaming-20261108/ACCEPTANCE_SUMMARY.json` and
`RUNNER_LOG_VERIFICATION.json`.

Earlier framework, HMR, full Unix PHP/database, QA-desktop and upgrade results are
retained in the
[historical report](https://github.com/Sakeerin/StackCabin/blob/44a082bde38134d49e0aa1e0ab1242c3aec1e6c8/docs/IMPLEMENTATION_STATUS.md).
That report preserves source/run-specific evidence and earlier failed attempts;
its old test counts and download links are historical. Local evidence, projects,
databases and runtime archives were retained when consolidating this report.

Earlier Windows framework checks installed Express/Vue/React/Nest/Next/Laravel
dependencies and served real HTTP; Laravel ran PHP and Vite together. React/Vue/
Next browser HMR preserved a clicked counter, including WebSocket upgrades.
Earlier isolated Unix QA desktops exercised all eleven runtimes through IPC,
PHP/Node start/stop, SQL and new-identity backup restore, then produced normal
QA installers. These QA catalogs remain separate from the shipping catalog.

## Remaining production gates

Native release preparation now requires verified Ubuntu source/version ownership,
descriptor contents, complete source bundles and matching packaged library/license
bytes. Fifteen preparation regressions, twelve native-stack checks, eleven workflow
contracts, thirteen transfer-verification cases, 47 Python packaging-helper cases
and actionlint passed. Linux source
collection initially failed on an incorrect OS API call; the corrected API has a
regression case. Two subsequent PHP builds correctly rejected preinstalled PGDG
libpq sources absent from the configured Ubuntu indexes. The disposable builder
now selects Ubuntu libpq and checks exact source availability before compilation.
All six failed attempts remain excluded from accepted results.

The twelve reviewed runtimes assembled into 109 candidate files with sixty unique
source archives, including 42 Ubuntu bundles for 41 source-package versions. All
108 checksum records passed independently. Original metadata remains intact;
proposed immutable URLs do not sign or publish a catalog. Evidence is in
`artifacts/native-transfer-review-20261104/independent-reviewed-candidate.json` and
`payload/`. The new small evidence also retains the exact producer identities,
source JSON and a separately retained manifest hash.
The read-only hosted preparation passed in
[41803437796](https://github.com/Sakeerin/StackCabin/actions/runs/41803437796),
source `9dee7f3`. Its unsigned, unpublished artifact has seven-day retention.
The previous 3 November Linux inputs are now rejected before staging because they
lack Ubuntu source records; their historical evidence remains preserved.
See [source records](RUNTIME_SOURCES.md) and [release preparation](RELEASING.md).
Publication, redistribution review and baseline-machine acceptance remain below.

The post-publication verifier streams every public asset against that retained pin
without credentials, rejects foreign/non-HTTPS redirects and truncated/changed
bytes, and writes completion only after all files pass. A real upstream Caddy
archive passed its HTTPS/redirect/hash transport. The unpublished StackCabin tag
returned HTTP 404 and created no hosted completion report. Full public StackCabin
hosted verification therefore remains pending actual publication; local integrity
does not set production approval.

1. **Complete the shipping runtime catalog.** Its signed development catalog has
   32 entries: cross-platform Node/Caddy/Composer/package managers/CA artifacts,
   with PHP and database packages for Windows x64. Normal Unix previews correctly
   mark missing PHP/MariaDB/PostgreSQL packages unavailable. Publish reviewed Unix
   packs at stable HTTPS URLs and certify them before signing the complete
   production catalog. Source/checksum pins are in
   `runtime-catalog/source-archives.json`; `.github/native-test-builds.json` selects
   temporary CI archives for internal tests. Every macOS library must measure at
   most 14.0; earlier incompatible PHP/Intel MariaDB archives stay excluded.
   Native MariaDB omits optional Mroonga/CONNECT ODBC; its reviewed replacement
   avoids the newer Homebrew libltdl dependency. Unix runtime aliases/sockets
   preserve Unicode database paths.
2. **Certify clean machines.** Run online/offline setup, missing-prerequisite/UAC,
   upgrades, runtime/database, HMR, tray pointer, crash and disk-full checks on
   Windows 10 22H2/11 x64, native macOS 14 Intel/ARM, and Ubuntu Desktop 22.04/24.04
   x64. Hosted runners, WSL2, system-only PATH and Rosetta supplement those checks.
   [The VM guide](VM_ACCEPTANCE.md) covers the matrix and portable acceptance kits;
   [upgrade acceptance](UPGRADE_ACCEPTANCE.md) defines default/custom preservation.
   GitHub's [macOS 14 runner schedule](https://github.com/actions/runner-images/issues/13518)
   retires that hosted image on 2 November 2026. A maintained macOS 14 machine is
   required afterward; a newer runner cannot certify the older baseline.
3. **Configure production signing/distribution.** Supply catalog keys, Windows
   signing, Apple signing/notarization, a maintained signed app-update endpoint
   and release configuration. Self-update distribution remains disabled.
4. **Complete release review.** Review component licenses, corresponding source
   and prerequisite redistribution, plus the StackCabin name/domain/trademark.

Unavailable runtimes and browser-only previews are shown explicitly. Passing
development checks does not mark the production gate complete.
