# Clean-machine acceptance

Hosted CI runners contain developer tools. Their passing results do not certify
installation on a clean desktop. Record the OS/build, architecture, source commit,
installer SHA-256, catalog SHA-256, date, outcome and evidence for each VM.

Required machines are Windows 10 22H2 x64, Windows 11 x64, macOS 14 Intel and
Apple Silicon, and Ubuntu Desktop 22.04/24.04 x64. Rosetta checks supplement a
native Intel VM; they do not replace it.

Select the Windows x64, Ubuntu x64 or macOS ARM/Intel build from the
[installer verification table](https://github.com/Sakeerin/StackCabin/blob/main/docs/IMPLEMENTATION_STATUS.md#current-verification).
For a new test cycle, use [preview discovery](https://github.com/Sakeerin/StackCabin/blob/main/docs/PREVIEW_INSTALLERS.md)
to locate available downloads. Record the selected run and verify its
`SHA256SUMS.txt`. For a Windows kit already in hand, use the installer recorded
inside that kit as described below.
These are normal builds without E2E instrumentation and retain the signed
development catalog. Earlier `2b3836e` installers passed startup on
[macOS 14 ARM](https://github.com/Sakeerin/StackCabin/actions/runs/41270976722) and
[macOS 14 x64 through Rosetta](https://github.com/Sakeerin/StackCabin/actions/runs/41270979416)
on 1 November 2026. Current macOS 14 installers still need maintained-machine
execution. These hosted/Rosetta results do not replace native clean-machine checks
on the listed OS/architecture combinations.

## Windows runtime test kit

Use the complete Windows offline bundle built with the kit's installer run.
Its `windows-offline-verification` artifact includes the producer availability,
source and preflight reports along with the bundle ZIP digest in
`ARTIFACT_RECEIPT.json`. Save both before the seven-day download period ends.

The **Build and verify the Windows offline bundle** workflow now has a separate
hosted installation job. It downloads the produced artifact and invokes its
actual wrapper with `-Silent -InstallDirectory`, checks the installed version and
catalog/trust root, then runs the normal app against an existing ten-project
fixture under a restricted standard-user token. All eleven managed tools come
from the same offline pack. Concurrent PHP 8.4/8.5 and Node 22/24 HTTP, logical
database backup/restore, and preservation before/after app startup are verified.
The current harness also backs up a running managed project, verifies its restart
and checks routed/fallback HTTP. Database queries enter through the same guarded
core methods as desktop IPC. These checks retain the same source/catalog pins.
The `windows-offline-installation-evidence` artifact includes the transcript,
pre/post prerequisite checks, native logs and `acceptance.json` with the runner
image/OS and binary/manifest hashes. Hosted images have preinstalled software;
system-only PATH and unreachable online proxies do not replace the fresh-OS,
disconnected-network and interactive desktop checks below.

The manual **Build the Windows VM acceptance tool** workflow takes the normal
Windows installer run ID in `installer_run`. An empty input selects the latest
available Windows preview. The workflow checks out the selected installer's
commit, verifies its NSIS checksum, and builds the Rust `native-smoke` executable
and PowerShell wrapper from that checkout. Before publishing the kit it exercises
the wrapper with the matching offline runtimes under a standard-user token on a
hosted Windows runner. Use the following files to pair the kit with a VM test:

- `installer-availability.json` identifies the producer, source commit, artifact
  download and SHA-256 of the installer artifact ZIP.
- `INSTALLER_SHA256SUMS.txt` contains the expected hash of the extracted installer.
- `SOURCE_COMMIT.txt` and `SHA256SUMS.txt` identify the kit source and executable.

To prepare all three ZIPs on a machine with Python 3.11+ and authenticated
GitHub CLI access, supply the **VM tool run ID first** and the **offline bundle
run ID second**. Both must be successful StackCabin runs on `main` with
unexpired artifacts. For example, the 1 January 2027 set can be fetched while
the original installer is available:

```powershell
python .github/scripts/verify-windows-vm-kit.py 'D:/QA/StackCabin kit' --fetch 53119295197 53119285208
```

The command reads the original installer run from the verified VM tool ZIP,
checks GitHub's SHA-256 digests, and writes `SHA256SUMS.txt` once the archives
pass the checks below. It never runs an installer. Rerun after an interruption
to reuse completed ZIPs. If an existing file conflicts, choose a new directory.
The separate hosted reports are optional and must be downloaded separately.

For an unreliable connection, append `--resume` to the fetch command. The
installer and acceptance tool use 1 MiB ranges and the offline ZIP uses
8 MiB ranges with at most eight workers. Truncated responses are retried
up to twice. Allow
space for both the chunks and the assembled ZIP. After an interruption, run
the same command again in the same directory. The verifier checks each saved
chunk before reuse, then checks the entire ZIP against GitHub's SHA-256 before
publishing it. A server that ignores the requested range is rejected. Only
transfer the three verified ZIPs and `SHA256SUMS.txt` to the test machine.

For manual preparation, verify the kit ZIP against its GitHub artifact digest before extraction.
On the preparation machine, a retained set can be checked with Python 3.11+
from the StackCabin checkout. Place the three original artifact ZIPs together as
`windows-installer.zip`, `windows-offline.zip` and `windows-vm-acceptance.zip`.
Use a `SHA256SUMS.txt` in that directory with the independently recorded GitHub
artifact SHA-256, two spaces and the corresponding local filename on each line.

```powershell
python .github/scripts/verify-windows-vm-kit.py 'D:/QA/StackCabin kit'
```

The command reads the three archives in place. It checks their digests, the
installer run and commit, both installer copies and the acceptance executable.
It also matches the offline manifest to the packaging report, checks the size
and SHA-256 of every listed file, and reports missing or unlisted payloads.
Record the reported run and commit with the VM results.

To cross-check the hosted installation, extract `windows-offline-verification`
into a `verification/` directory and `windows-offline-installation-evidence`
into an adjacent `installation/` directory. Both artifacts must come from the
same successful offline bundle run. Pass their common parent to the verifier:

```powershell
python .github/scripts/verify-windows-vm-kit.py 'D:/QA/StackCabin kit' --evidence 'D:/QA/reports'
```

This also checks the producer's ZIP digest, build and installer identities,
installed catalog and trust files, runtime count, prerequisite checks and
standard-user persistence result. A missing prerequisite before installation
is allowed if the post-installation check confirms it is present. These checks
compare reports to the selected files. They do not run the installer or certify
a clean VM. Without `--evidence`, the command checks the three ZIPs alone.

From the extracted kit directory, use PowerShell to check the normal installer
ZIP before copying it to the VM. Adjust the path for the downloaded ZIP.

```powershell
$selected = Get-Content -Raw -LiteralPath 'installer-availability.json' | ConvertFrom-Json
$source = (Get-Content -Raw -LiteralPath 'SOURCE_COMMIT.txt').Trim()
if ($source -ne $selected.sourceCommit) { throw 'Kit and installer source commits differ' }
$zip = Get-FileHash -Algorithm SHA256 -LiteralPath '../windows-installer.zip'
if ($zip.Hash -ne $selected.artifacts[0].archiveSha256) { throw 'Wrong installer ZIP for this kit' }
```

The `runUrl` and `artifacts[0].url` fields identify the exact producer and
download. After extraction, compare the EXE's SHA-256 against
`INSTALLER_SHA256SUMS.txt`. The offline bundle's `StackCabin-setup.exe` must
have this same digest. Keep the verified files together for disconnected runs.

This internal QA harness needs no system Rust, npm,
PHP, Node or database installation. Install StackCabin first so its Microsoft
prerequisites are available. Verify the kit's binary against `SHA256SUMS.txt`.
The wrapper also checks that hash automatically and rejects file, junction and
symlink workspaces before creating acceptance data.

On a clean VM with internet access, use a new dedicated workspace:

```powershell
./Invoke-StackCabinAcceptance.ps1 -Workspace "$env:LOCALAPPDATA/StackCabin QA/online ทดสอบ"
```

Restore a clean snapshot, copy the complete Windows offline bundle and test kit,
disconnect networking, and run its read-only preflight first:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:/offline-windows-x64/Install-StackCabin.ps1' -CheckOnly
```

Record the JSON report and confirm that no app or prerequisite was installed.
Missing/damaged runtime archives and prerequisites must fail before installation.
Then run the bundle's `Install.cmd` and use another workspace:

```powershell
./Invoke-StackCabinAcceptance.ps1 -Workspace "$env:LOCALAPPDATA/StackCabin QA/offline ทดสอบ" -OfflinePack 'D:/offline-windows-x64'
```

The harness uses the compiled signed catalog, verifies archive hashes, runs PHP
8.4/8.5 and Node 22/24 concurrently through Caddy, checks the PHP/Node version reported
by each server, executes npm/pnpm/Yarn, provisions project databases, reads/writes,
backs up and restores MariaDB/PostgreSQL, and stops its owned servers. It retains
the disposable project/data folders and `acceptance.log` for inspection. It does
not delete an existing workspace or install system development tools.

## Combined Unix runtime verification

The manual **Verify the combined native stack** workflow downloads the four
reviewed native packages listed in `.github/native-test-builds.json`.
It verifies component/version/platform/architecture/source identity, archive size
and SHA-256, and the macOS 14.0 minimum before signing a temporary test catalog.
Both Ubuntu versions use the same Ubuntu 22.04 packages. Hosted macOS checks run
on 15 ARM, 15 x64 through preinstalled Rosetta, and native Intel 15. macOS 14
execution uses a maintained test machine after GitHub's hosted-image retirement.

In an ephemeral checkout, it assembles matching offline runtime archives and
runs the real core with those archives in a new Thai/spaced workspace. Static,
Node 22/24 and PHP 8.4/8.5 projects stay running while both databases are
provisioned and backed up/restored. Afterward every readable-host and loopback
route is checked again, including the actual runtime reported by the server.
This catches changes that redirect an already-running project to another runtime.

This workflow does not publish a catalog or change the shipping application's
trusted key. It downloads dependencies during pack preparation and does not
establish clean-machine or disconnected-desktop certification. CI artifacts
expire after seven days: update the reviewed run selections after rebuilding;
missing/expired packages must fail rather than silently use another build.

To prepare a VM kit, select the platform and enable `package_qa` on that workflow.
Use `linux-baseline` to build the Linux kit on Ubuntu 22.04; `linux` runs both
Ubuntu versions. Keep the Ubuntu 22.04 executable for testing the older baseline.
After the combined tests pass, it builds the real acceptance executable in release
mode and packages it with the matching offline archives, source commit, checksums,
component notices and this guide. Download the `native-qa-*.tar.gz` artifact and
its `.sha256`, verify the archive, then extract it to preserve executable modes.
The temporary catalog's private key and CI keychain are excluded.

Install the matching StackCabin preview first for system prerequisites, log in as
an ordinary desktop user, and unlock the normal credential store (login Keychain
on macOS or the desktop Secret Service on Linux). Disconnect the VM's network,
then run from the extracted kit with a new workspace:

```bash
bash ./Run-StackCabinAcceptance.sh "$HOME/StackCabin QA/offline ทดสอบ" ./offline
```

The script verifies its executable hash and refuses nonempty or symlink
workspaces. It installs no system development tools and keeps `acceptance.log`.
This is an internal runtime harness with a development catalog compiled into it;
its offline pack matches that harness and cannot add Unix packages to the normal
preview UI. Test the actual desktop installer and UI separately using the checks
below. Framework dependency installation still needs platform-specific caches.

**Verify an existing Unix acceptance kit** reuses a previously built artifact on
another supported hosted runner without invoking Cargo/npm or rebuilding it.
On Linux it verifies the archive, enters a new network namespace containing only
loopback, then runs the entire portable harness as the ordinary runner user with
a fresh OS credential store. It refuses a namespace with any external interface.
This establishes runtime installation and operation without an external network;
it still does not replace installation on a clean desktop VM.

Internal kit evidence from 24 October 2026 (artifacts expire after seven days):

| Target       | Build and verification                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows x64  | [Release harness and five wrapper safeguard checks](https://github.com/Sakeerin/StackCabin/actions/runs/40056740193); use the matching Windows offline pack from the normal catalog                                             |
| macOS 14 ARM | [Build, package, extract and run](https://github.com/Sakeerin/StackCabin/actions/runs/40057001216)                                                                                                                              |
| macOS x64    | [Native Intel 15 and macOS 14 through Rosetta](https://github.com/Sakeerin/StackCabin/actions/runs/40057509499); select the matching artifact, including the macOS 14 x64 kit for baseline testing                              |
| Ubuntu x64   | [Ubuntu 22.04 kit](https://github.com/Sakeerin/StackCabin/actions/runs/40057065876), reused successfully on [Ubuntu 24.04 with no external network interfaces](https://github.com/Sakeerin/StackCabin/actions/runs/40057428684) |

Use `SOURCE_COMMIT.txt` and the included checksums to identify the exact kit.
These internal runtime tests complement the desktop/installer VM record below.

## Unix QA desktop installers

The manual **Build Unix QA desktop installers with offline runtimes** workflow
builds the real **StackCabin QA** desktop application with the verified catalog
from an existing runtime kit. Select `linux`, `macos-arm64`, `macos-x64`, or `all`.
It verifies the catalog signature and every archive before building. A native
WebDriver session installs all eleven target runtimes, uses the UI Start/Stop
buttons for PHP and Node, verifies actual HTTP runtime versions, writes both
server databases and restores each backup into a distinct project/database.
Long IPC operations are polled without holding the driver's 30-second eval call.

After acceptance, it rebuilds without E2E plugins and packages `.deb`/`.AppImage`
or `.dmg` with the matching `offline` folder, checksums, notices and source commit
IDs. Download the `desktop-qa-*` artifact, verify/extract the `.tar.gz` and follow
its README, also available as [QA_DESKTOP.md](QA_DESKTOP.md). The application has
its own binary, application ID, metadata and OS credential namespace, with a QA
banner. Its development catalog does not change the normal preview catalog.

**Verify an existing QA desktop installer on the baseline** reuses these exact
installer files on Ubuntu 24.04 or current macOS 15 ARM/Intel without rebuilding
the application. For Linux, `normal_installer_run` selects the successful normal
preview build used for coexistence checks. macOS 14 must be checked separately
on a maintained machine.
It checks checksums, package identity and actual normal application startup in
an isolated data directory. On Linux it first installs the normal preview and
confirms the QA installation preserves that executable, then starts the QA deb
and AppImage. This startup check is separate from runtime acceptance and does
not certify a clean desktop, offline system prerequisites or upgrades.

## Desktop checks on every target

The [packaged preservation workflow](UPGRADE_ACCEPTANCE.md) provides automated
same-schema preview 0.1.0 → unpublished 0.1.1 replacement checks with real project,
runtime, credential, database and backup data. It complements the supported-release
and clean-desktop upgrade checks below.

The core owner-crash regression launches two real process trees and an unrelated
HTTP process, kills only their supervisor host, and checks descendant process
exit, closed ports and the unrelated server's continued health. It runs with the
core tests on every CI target. Record actual desktop crash and tray/Quit behavior
on each VM as required below.

After building with the explicit E2E feature, `npm run test:lifecycle` exercises
the actual application's native window-close events, shared Tray Open/Quit
handlers, repeated Quit while shutdown is pending, and abrupt app termination.
It verifies an owned HTTP service stops while an unrelated server stays healthy,
and records shutdown completion before normal exit. The deterministic shutdown
barrier and fixed loopback child fixture are absent from normal builds. This
automation does not click the OS tray menu; include that interaction on each VM.

The busy session also verifies that Quit rejects new IPC writes while an already
accepted SQLite settings transaction finishes before service shutdown. Core
regressions exercise cancellation of real dependency processes and active/queued
runtime installs, plus real backup/SQLite restore completion during shutdown.

1. Start from a clean snapshot without development runtimes. Test installation
   online, then repeat from a fresh snapshot with the complete offline payload
   while disconnected. Record prerequisite prompts and reboot requests.
   In **Runtimes**, use the folder picker to open a disposable copy of the pack
   in a path with spaces and Thai text. Choose two missing tools, leaving a
   third unchecked. Move one selected archive out of the copy after inspection
   and submit. Verify neither tool was installed. Restore the file, choose
   **Check again**, install the same two tools and confirm the third is absent.
   Reopen the app and verify both installations persist. For a larger batch,
   cancel after the first tool finishes and confirm a rescan offers only the
   remaining tools. Never modify the retained original pack.
   Export a copy of the cached archives. Open **Manage download cache** and
   verify nothing is selected. Select one file and cancel. Reopen, check the
   total is unchanged, then delete only that file. Restart the app and confirm
   the tool still runs. Verify the exported copy remains intact and the next
   export omits only the deleted archive.
2. Create/import all nine presets. Framework dependencies require an internet
   connection or a cache prepared for that OS; runtime archives alone do not
   include arbitrary npm/Composer packages.
3. Run concurrent PHP/Node versions, Laravel with Vite, readable localhost URLs
   and loopback fallbacks. Verify Vue/React/Next source edits update the browser
   while preserving a clicked state counter. Record WebSocket/HMR failures.
4. Occupy a preferred port using a separate program, then start a project. Verify
   StackCabin chooses another port and leaves the separate program running.
5. Test Stop/Restart, closing to tray and Quit. Terminate the app abruptly during
   a running project; verify no owned children remain and unrelated processes
   remain alive. Inspect addresses to confirm services bind only to loopback.
   Also Quit during download, dependency installation, backup, restore and SQL
   writes. Install/dependency cancellation must finish cleanup; already accepted
   data operations must settle before their database stops. Verify late work is
   rejected and backups do not restart a project while the app is quitting.
6. Test interrupted installation, insufficient space and retry. Verify a partial
   runtime never appears installed. Linux's bounded tmpfs ENOSPC CI result is
   complementary evidence; include platform-specific installer/storage failures.
7. Back up and restore source plus each database into a new project. Check secret
   exclusions, original project preservation, Thai/spaced paths and restored data.
   On builds with ZIP inspection, export two snapshots with different content.
   Use the native file picker to select the older ZIP and verify its name, date
   and contents. Cancel a second pick and check that the selection is unchanged.
   A database restore requires Trust. Choose an existing destination, check the
   error inside the dialog, then rename the destination and confirm Trust again.
   Verify the older files and rows in the copy and newer data in the original.
   Repeat with a files-only ZIP and leave Trust unchecked. Confirm the restored
   project cannot start until trusted.
8. Upgrade from the previous supported installer while retaining actual project
   data, selected runtimes, settings and backups. Exercise both the OS default
   data location without `STACKCABIN_DATA_DIR` and an explicit Thai/spaced custom
   directory. Record the actual data paths and source/target versions.

Keep failed checks open. Production signing, notarization, runtime hosting and
the corresponding-source/license review remain separate release requirements.
