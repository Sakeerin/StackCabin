# Packaged application preservation

The manual **Verify QA installer upgrade preserves real data** workflow checks
an existing QA 0.1.0 installer against an unpublished 0.1.1 test candidate.
Select Ubuntu 22.04 x64, macOS 15 ARM, native Intel macOS 15, or all three.
Both `macos-arm64` and `macos-x64` use current macOS 15 hosted runners. GitHub
[retired the macOS 14 image on 2 November 2026](https://github.com/actions/runner-images/issues/13518);
macOS 14 acceptance now requires a maintained baseline machine. Choosing a current
runner does not certify the older OS baseline. Supply `source_run` with a previous
successful **Build Unix QA desktop installers with offline runtimes** run; the
workflow no longer embeds expired QA build IDs. For `all`, that source run must
contain all three matching desktop packs.
The `data_location` input selects `default` (the default) or `custom`.
The repository's product version stays 0.1.0; this workflow does not publish a
release or enable application self-update.

The separate **Verify Windows installer upgrade preserves real data** workflow
uses normal Windows installers and the normal credential namespace. It is limited
to disposable GitHub-hosted runners; local and self-hosted execution is rejected
before an installer can run.

The current Unix QA repeat on 2 November passed all three targets in both
[default](https://github.com/Sakeerin/StackCabin/actions/runs/41390907584) and
[custom](https://github.com/Sakeerin/StackCabin/actions/runs/41390910274) mode.
Previous QA 0.1.0 installers came from
[41389144691](https://github.com/Sakeerin/StackCabin/actions/runs/41389144691),
source `6de306d`; unpublished 0.1.1 candidates used `57c61a4`. All six retained
ten projects, five databases, eleven tools and 78 file hashes per baseline.

## Existing data fixture

The workflow verifies a previous QA pack's checksums, signature and every matching
runtime archive, then compiles the real core against that exact catalog and QA
credential namespace. The existing `native-smoke` executable installs eleven
tools from those archives and prepares five concurrent static/PHP/Node projects,
both runtime branches, two server databases and restored copies of both.

`native-smoke record-persistence` adds a SQLite project and records ten real projects,
five existing database bindings, selected runtime IDs, trust, settings, source
files, runtime executable/receipt hashes and logical backup archives. It selects
Thai, dark theme and a nondefault proxy port. Recording refuses an existing
baseline or an incomplete fixture. It never records credentials in the manifest.

Verification opens the same SQLite metadata and compares every recorded field
and file. It reads the original/restored MariaDB and PostgreSQL rows through the
existing OS keychain credentials, reads SQLite, starts every stored project and
checks real HTTP content and PHP/Node version response headers. It does not
install tools, re-provision project accounts or repopulate the expected table.
Missing rows or accounts fail verification. Database listening ports
may change after a restart; database/user identity and all other manifest fields
remain checked. Owned services stop after each verification.

Preparation and verification use the same executable, avoiding cross-program
Keychain access in the unsigned macOS CI harness. This does not relax credential
access controls or establish signed-application trust migration across updates.
The workflow creates/unlocks its private keychain after compilation, sets a
one-hour lock timeout for the bounded acceptance step, and deletes that keychain
after evidence collection. It does not alter the user's login keychain settings.

## Installer replacement

The normal packaged QA executables contain no WebDriver plugins. Both versions
must open the populated data directory and preserve exact SQLite project/settings
rows through startup and process shutdown. The deeper runtime/database probe
runs in the current core acceptance executable after each application closes.
It supplements native UI E2E; it does not claim that the packaged UI itself was
driven to start all databases during this upgrade test.

For an existing data directory, readiness also requires an actual metadata file
handle in the installed process: `/proc` inode/device matching on Linux or
`lsof` process/inode matching on macOS. Windows queries the file's actual users
through [Restart Manager's RmGetList](https://learn.microsoft.com/en-us/windows/win32/api/restartmanager/nf-restartmanager-rmgetlist),
without requesting process shutdown or restart. This proves the application opened
the existing database before the check succeeds. Three regressions exercise a real
SQLite open/close lifecycle and reject a different database or a different process.

- Ubuntu installs the actual previous `.deb`, then uses `dpkg` to upgrade the
  same package from 0.1.0 to 0.1.1 and checks the installed version.
- macOS mounts the actual DMGs, checks application identity/version and every
  Mach-O dependency/minimum OS, and replaces the app at the same Thai/spaced
  destination. The old bundle is retained beside the candidate for inspection.

Both applications use the same existing data directory. Their startup
helper reads metadata in SQLite read-only mode, refuses unknown/incomplete
fixtures, and never deletes an existing data directory. Three helper regressions
check Unicode/settings preservation, future-schema refusal and incomplete-fixture
refusal before launching a process.

Unix default mode uses `~/Library/Application Support/dev.stackcabin.qa` on macOS
or `${XDG_DATA_HOME:-$HOME/.local/share}/dev.stackcabin.qa` on Linux (relative XDG
values fall back to the home directory). It refuses any existing target, creates
the physical default folder and links only the native fixture's `app-data` path
to it. Both installed applications start without `STACKCABIN_DATA_DIR`; the
expected database and its actual process file handle must still match. Custom
mode retains the earlier dedicated directory. Both installer scripts refuse local
and self-hosted execution before preparing data or installing packages.

`upgrade-evidence-*` artifacts contain the acceptance log and baseline hashes
for seven days. They exclude installed runtime archives, databases, OS keychains
and catalog private keys. The candidate installers are not published.

## Windows NSIS acceptance

For each Windows launch the packaged probe requires a live WebView2 browser
directly parented by the application within the startup check. It keeps
wait-only handles to those processes and stops only the application it launched.
After the host exits, the browsers have a shared 15 seconds to finish. The log
records the number observed, how many were still running at host exit and the
wait in milliseconds. A missing browser, early host exit or shutdown timeout
fails that launch and aborts the sequence without retrying. This checks process
lifetime. Interactive rendering and normal tray shutdown still need desktop QA.

On **25 December 2026**, [both upgrade jobs](https://github.com/Sakeerin/StackCabin/actions/runs/51711468007)
passed on the first attempt with the [24 December installer](https://github.com/Sakeerin/StackCabin/actions/runs/51553359962)
from `6311f90` and an unpublished 0.1.1 candidate from `a2e6216`.
Each job verified ten projects and five databases three times, before and
after the baseline application run and again after ten candidate starts.
Settings, eleven installed tools and 79 file hashes matched each baseline.
The reports are in `artifacts/upgrade-evidence-51711468007/`.

| Data location | Baseline wait | Ten candidate waits | Browsers still running at first check |
| --- | ---: | ---: | ---: |
| OS default | 407 ms | 187–938 ms | 11 of 11 |
| Custom path with Thai text and spaces | 485 ms | 172–906 ms | 11 of 11 |

On **22 December 2026**, [both upgrade jobs](https://github.com/Sakeerin/StackCabin/actions/runs/51018943044)
passed with the [19 December installer](https://github.com/Sakeerin/StackCabin/actions/runs/50445593839)
from `41123eb` and an unpublished 0.1.1 candidate from `dbc0188`. After ten
starts per data location, each fixture retained ten projects, five databases,
eleven tools, settings and 79 file hashes. The evidence is in
`artifacts/upgrade-evidence-51018943044/`.

On **21 December 2026**, the [two Windows jobs](https://github.com/Sakeerin/StackCabin/actions/runs/50762303472)
upgraded the [17 December 0.1.0 installer](https://github.com/Sakeerin/StackCabin/actions/runs/50032063802)
from `e1f14a9` to an unpublished 0.1.1 candidate built at `fbc649c`.
Both the default and custom data directories passed ten consecutive candidate
starts. Each retained ten projects, five databases, eleven tools, user settings
and 79 matching file hashes. The hosted logs and baselines are in
`artifacts/upgrade-evidence-50762303472/`. A clean Windows desktop VM is
still needed for interactive upgrade acceptance.

On **9 December 2026**, both hosted Windows jobs upgraded the 0.1.0 installer
from [build 48011281631](https://github.com/Sakeerin/StackCabin/actions/runs/48011281631)
to an unpublished 0.1.1 candidate built from the same application source,
`a47e979`. Each job opened the populated database on ten consecutive candidate
starts. The final checks verified ten projects, five databases, eleven tools and
79 file hashes in each data location. The logs and baselines are retained in
`artifacts/upgrade-evidence-48237745181/`. [Upgrade run](https://github.com/Sakeerin/StackCabin/actions/runs/48237745181)

The earlier test on **2 November 2026** passed both data locations in
[run 41390154940](https://github.com/Sakeerin/StackCabin/actions/runs/41390154940).
The previous normal installer is source `2b3836e` from build `41209952479`; the
unpublished 0.1.1 candidate is source `57c61a4`. Each job preserved ten projects,
five existing databases, eleven tools and 78 file hashes, with actual metadata
file use by both installed versions and core HTTP/runtime/SQL checks afterward.
Both jobs also proved that the complete PHP/Node fixture overrides an unsupported
inherited branch filter. Transcripts and baseline hashes are retained locally in
`artifacts/native-refresh-20261102/windows-soak/` and in that run's evidence artifacts.
After replacement, each job required ten consecutive successful packaged-app
startups against the populated database. The first failed launch aborts the job;
a later success cannot replace it. All twenty launches passed before the final
core HTTP/SQL and identity/hash verification.

An earlier [default-data run](https://github.com/Sakeerin/StackCabin/actions/runs/41386419016)
reported SQLite readonly during candidate startup after its preceding data checks
passed. Its cause remains unconfirmed. The app now preserves the SQLite extended
error and metadata path, and failure-only Windows diagnostics inspect file
attributes/write-handle access without repairing permissions or creating files.
The diagnostic default repeat and both ten-start runs passed. The original failed
log is retained in `artifacts/native-refresh-20261102/windows-upgrade-failed.log`
for further maintained-VM soak work.

The Windows workflow downloads and checksums an existing normal 0.1.0 installer
(the successful build run is an explicit input). It assembles the eleven matching
Windows offline runtimes from the shipping development catalog and builds an
unpublished normal 0.1.1 NSIS candidate without E2E plugins. The source version and
catalog remain unchanged. Actual installer hashes and both source commits are logged.
The `data_location` input selects `custom`, `default`, or `both` (the default).
Each location runs on a separate disposable hosted machine.
The wrapper explicitly selects Node 22/24 and PHP 8.4/8.5 and restores the
caller's branch filter afterward. Both hosted jobs inherit an intentionally
unsupported filter, so an omitted override cannot pass with only a static
project. Supply the prior installer's successful run ID explicitly; refresh that
selection when its artifact expires.

The old installer runs first so that its Microsoft prerequisites are available.
Both installed versions must report the expected version and contain exactly the
same catalog, signature and trust root as the acceptance executable. The native
harness then prepares and records the same ten-project/five-database fixture
described above. After the old installed application opens that data, the real
core verifies the persisted data before the candidate replaces the installation
at the same Thai/spaced destination. Startup, actual metadata-file use, exact
project/settings rows, live HTTP/runtime pins and existing database reads are
checked again after replacement. No fixture is reset to make the candidate pass.

Hosted Windows runners use an administrative account. PostgreSQL refuses an
administrative server token, so acceptance launches the core and packaged-app
probe with a restricted token: the same user SID and credential identity, with
administrator/power-user groups and administrative privileges disabled. The helper
checks that identity before starting, quotes literal arguments without a shell,
and contains each process tree in its own kill-on-close Job Object before resuming
it. The new token's default ACL explicitly retains the current user, so disabling
the administrator group does not deny access to the child's own process/pipe
objects (the same requirement described by PostgreSQL's
[AddUserToTokenDacl](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/common/exec.c)).
Before downloading runtimes or compiling, an actual Python child must prove it
is non-administrative and receives literal Unicode, empty and quoted arguments.
Only the new disposable fixture parent receives an explicit user-SID write
grant. Installers keep the runner's normal prerequisite installation context.
This is an internal CI launcher, not a change to the product's process supervisor.

Custom mode uses a dedicated Thai/spaced directory. Default mode uses the real
Windows roaming application-data folder, obtained through Windows' known-folder
API, under `dev.stackcabin.desktop`. It refuses pre-existing data before installing
anything and creates a physical application-data directory. Only the native
acceptance workspace's `app-data` path is a junction to that directory; the
installed application is launched without `STACKCABIN_DATA_DIR` and must itself
open the exact populated default database. Inherited overrides are removed only
from the child's environment. Two Rust checks preserve the manifest's logical
`app-data` keys for either physical layout and reject unrelated file paths.

`upgrade-evidence-windows-x64-custom` and `upgrade-evidence-windows-x64-default`
contain only their transcript and credential-free preservation hashes. The first
custom-only run used the artifact name `upgrade-evidence-windows-x64`.

[Run 40654545909](https://github.com/Sakeerin/StackCabin/actions/runs/40654545909/job/122702304801)
passed on 28 October 2026. The previous installer came from source
`a9fd4767d859ca740777aa895d85fd9b0a1873de`; the candidate and acceptance executable
came from `0680f06bf75c0b1935748039c863a1273bb7e4c6`. Both installed versions opened
the same existing metadata, with actual file use confirmed through Restart
Manager. The final baseline retains ten projects, five database bindings, eleven
tools and 78 file hashes; Thai, dark theme and proxy port 18080 also remain intact.
The real core read every original/restored database and verified all ten projects'
HTTP/runtime versions after replacement.

[Run 40668451630](https://github.com/Sakeerin/StackCabin/actions/runs/40668451630)
then passed both default and custom data locations on separate Windows runners.
Both installed versions used the real roaming data directory in default mode,
without `STACKCABIN_DATA_DIR`. Each mode retained the same ten-project,
five-database, eleven-tool and 78-hash fixture, including all existing SQL rows,
runtime versions and exact settings.

## OS default data verification

Default-path 0.1.0 → unpublished 0.1.1 checks on 28 October 2026:

| Target           | Installed application | Evidence                                                                                                                   |
| ---------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Windows x64      | Normal NSIS           | [Physical roaming data directory](https://github.com/Sakeerin/StackCabin/actions/runs/40668451630/job/122748871893)        |
| Ubuntu 22.04 x64 | QA deb                | [Physical home data directory](https://github.com/Sakeerin/StackCabin/actions/runs/40668991214/job/122750675963)           |
| macOS 14 ARM     | QA DMG                | [Physical Application Support directory](https://github.com/Sakeerin/StackCabin/actions/runs/40668991214/job/122750676266) |
| macOS 15 ARM     | QA DMG                | [Current Apple Silicon runner](https://github.com/Sakeerin/StackCabin/actions/runs/40670379025/job/122755339817)           |
| macOS 15 Intel   | QA DMG                | [Native Intel default directory](https://github.com/Sakeerin/StackCabin/actions/runs/40668991214/job/122750676400)         |

Each passing target opens the same physical default metadata file in both
installed versions without an override. The real core verifies ten projects,
five database bindings, eleven tools, 78 hashes and exact Thai/dark/proxy settings
before and after replacement. The packaged process's actual metadata handle is
checked independently of the core probe.

## Limits

This establishes same-schema preview replacement on hosted developer machines.
It does not establish migration from a supported public release, upgrade across
metadata schema versions, AppImage replacement,
native macOS 14 Intel acceptance, or clean-machine certification. Repeat the
[VM checklist](VM_ACCEPTANCE.md) with actual signed supported release versions
before certifying an upgrade path. Runtime major-version migration remains an
explicit database dump/restore operation.

## Verification evidence

Populated 0.1.0 → unpublished 0.1.1 checks on 24 October 2026 (Unix) and
28 October 2026 (Windows):

| Target           | Result | Evidence                                                                                                       |
| ---------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| Windows x64      | Passed | [Actual NSIS upgrade](https://github.com/Sakeerin/StackCabin/actions/runs/40654545909/job/122702304801)        |
| Ubuntu 22.04 x64 | Passed | [Installed deb upgrade](https://github.com/Sakeerin/StackCabin/actions/runs/40104040800/job/120901909714)      |
| macOS 14 ARM     | Passed | [Actual DMG app replacement](https://github.com/Sakeerin/StackCabin/actions/runs/40104040800/job/120901909952) |
| macOS 15 Intel   | Passed | [Native Intel check](https://github.com/Sakeerin/StackCabin/actions/runs/40104040800/job/120901909920)         |

Each passing target retains all ten projects, their trust/settings/runtime pins, source and backup
hashes, executable hashes and readable original/restored MariaDB/PostgreSQL/SQLite
data. Normal packaged application startup was checked before and after replacement;
the native core probe checked actual runtime versions and database contents.
The installed process's metadata file handle was checked for both versions.
