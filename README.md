# StackCabin

**Your development stack, ready to run.**

A local desktop workspace for PHP, Node.js, Vue, React, Laravel, NestJS, Next.js,
Express, and static sites. Built with Tauri 2, React, TypeScript, Rust, and SQLite.
No account, telemetry, Docker requirement, or global PATH modifications.

**Development preview:** see [implementation and verification status](docs/IMPLEMENTATION_STATUS.md)
for the tested behavior and the remaining three-platform release gates.

[คู่มือเริ่มใช้งานภาษาไทย](docs/QUICKSTART.th.md)

For the latest preview, open [installer builds](https://github.com/Sakeerin/StackCabin/actions/workflows/preview-installers.yml)
and choose a successful run with downloads for your platform. Actions downloads
expire after seven days. From a checkout with Python 3.11+, Node.js and an
authenticated GitHub CLI, you can also download and verify the matching ZIP:

```sh
python .github/scripts/fetch-preview-installers.py
```

The command saves the ZIP under `artifacts/preview-<run-id>/` and checks the
installers inside. See [preview downloads](docs/PREVIEW_INSTALLERS.md) to
resume a transfer, select another platform or inspect metadata only.

The [2 January 2027 development installers](https://github.com/Sakeerin/StackCabin/actions/runs/53216168074)
use `98e91e7`. In **Runtimes**, choose **Manage download cache** to reclaim
space without removing installed tools. Export a copy first if you need to
reinstall offline.

Open a project's **Logs** tab to search messages or filter by
stdout, stderr, status changes or application errors. Scroll up to read older
lines and select **Jump to latest** to follow new output. **Pause display**
freezes the view while processes keep running. **Resume display** reapplies
your filters to the latest 2,000 events shared across projects.

In **Runtimes**, select a project name to see its configuration.
The **Unused** filter shows installed versions that no registered project needs
and their combined size. Stop all projects and services before removing a tool.
Even a stopped project keeps its selected runtimes and shared tools protected.

On the Backups page, choose a project's dated entry to restore
that copy into a new folder, or use **Restore from ZIP** for an external archive.
Review the project, date and contents before continuing. Database restores
require explicit trust. If the destination exists, change its name in the same
dialog and confirm trust again. The original folder stays intact.
Backup reports the source path if the archive cannot preserve a
filename, including a literal backslash on Unix. Restore checks that the project's
database settings, snapshot and checksum record agree before creating the
destination. Imports read PHP and Node.js versions from project files. For npm
projects the setup review and dependency installation both use `npm ci` when
the project has `package-lock.json` or `npm-shrinkwrap.json`.
Each installer includes the 943 license and attribution files verified against
the locked Rust archives, plus upstream notices for 40 additional crate versions.
Choose the matching `development-installers-*` artifact for Windows x64 (NSIS),
Ubuntu x64 (deb/AppImage), or macOS (Intel or Apple Silicon DMG). Verify the
download with its `SHA256SUMS.txt`. GitHub retains these downloads until 8 January 2027 UTC.
Signing and clean-machine certification remain release gates.

The [2 January 2027 Windows offline bundle](https://github.com/Sakeerin/StackCabin/actions/runs/53218034449/artifacts/18432428330)
includes the same `98e91e7` Windows installer with offline file checks. Extract the ZIP
and open `offline-windows-x64/Install.cmd`. A [hosted Windows installation](https://github.com/Sakeerin/StackCabin/actions/runs/53218034449)
verified eleven tools, tested MariaDB and PostgreSQL backup and restore, and
reopened ten projects and five databases. The runner already had Visual C++
and WebView2 installed.

For [VM testing](docs/VM_ACCEPTANCE.md#windows-runtime-test-kit), save the
[matching installer](https://github.com/Sakeerin/StackCabin/actions/runs/53216168074/artifacts/18433060487)
along with the offline bundle, [VM test kit](https://github.com/Sakeerin/StackCabin/actions/runs/53218038934/artifacts/18431329841),
[build report](https://github.com/Sakeerin/StackCabin/actions/runs/53218034449/artifacts/18433655020)
and [installation evidence](https://github.com/Sakeerin/StackCabin/actions/runs/53218034449/artifacts/18433026997)
before the artifacts expire on 8 January 2027 UTC.

Historical internal [Unix QA desktop packs](https://github.com/Sakeerin/StackCabin/actions/runs/41389144691)
included matching offline PHP 8.4/8.5, Node 22/24 and database runtimes for Linux,
macOS ARM and Intel. Follow the [QA guide](docs/QA_DESKTOP.md); these use a separate
application/data identity while stable public Unix runtime hosting is prepared.
Their seven-day downloads have expired; the guide describes rebuilding them.

## Run the application

Development prerequisites: Node.js 22.16+ or 24 LTS, npm, stable Rust, and the
[Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.
These are development prerequisites; packaged application users do not need Rust.

```sh
npm ci
npm run desktop
```

```sh
npm run build             # Compile TypeScript and the production frontend
npm run dev               # Browser preview on http://127.0.0.1:1420
npm run desktop:build     # Create local desktop installer packages
```

The browser preview explicitly disables native operations. File selection,
processes, runtimes, and databases are available in the desktop application.

Windows bundling downloads and verifies a pinned Microsoft Visual C++ x64
prerequisite and embeds it in NSIS. Setup checks the installed version and may
request administrator approval for Microsoft's installer. Full offline bundles
also include WebView2; see the Thai quickstart for installation steps.

## What is implemented

- Create and detect nine project presets, import existing folders, and persist
  projects in an application-owned SQLite database.
- Select PHP/Node versions per project. Execution requires explicit project trust.
- Prevent overlapping commands on one project until cleanup finishes; other
  projects remain available. Untrusted starts reject before database/port changes.
- Install catalogued runtimes online or from a local offline pack, checking the
  Ed25519 catalog signature, SHA-256, archive paths, and required executables.
- Run managed Node/package-manager commands, PHP FastCGI, and static sites behind
  Caddy. Report real process state and stream stdout/stderr into the UI.
- Contain Windows child trees with Job Objects; Unix process groups have a
  parent-death watchdog. Quitting stops application-owned services.
- Provision separate MariaDB/PostgreSQL databases and users on shared servers,
  or attach an SQLite file. Credentials are stored in the OS keychain.
- Back up project files and consistent database snapshots. Restore into a new
  folder and database. Dependencies, `.env` files, private keys, and Git metadata
  are excluded by default.
- English/Thai interface, light/dark/system themes, tray behavior, and diagnostics.

## Runtime catalog and release status

This checkout contains a **signed development catalog**, not a production release
trust root. The development private key is in ignored `.local/`; it is never part
of the source distribution or installer. Production signing keys must be supplied
by the release maintainer. The release workflow requires independently retained
signing-receipt and production public-key hashes before admitting installer builds.
It rejects development identities, changed signing outputs and missing platform
packages; see [release preparation](docs/RELEASING.md).

Node.js, Caddy, Composer, pnpm, Yarn, and CA bundle catalog entries cover Windows
x64, macOS Intel/Apple Silicon, and Linux x64. PHP Windows packages are resolved
from the PHP publisher. Unix PHP and database packs can be built from reviewed
publisher source archives with the native runtime workflow. Only packages present
in the signed catalog are installable; the application does not substitute a
system installation or silently switch database engines.

```sh
node scripts/verify-catalog.mjs
node scripts/build-catalog.mjs --dev
# Append reviewed native artifacts using --extra=path/to/artifacts.json.
# Production: set STACKCABIN_CATALOG_PRIVATE_KEY and omit --dev.
node scripts/verify-catalog.mjs --release
```

The intended release matrix is Windows 10 22H2/11 x64, macOS 14+ Intel/Apple
Silicon, and Ubuntu 22.04/24.04 x64. Cross-platform source and CI are provided;
a platform is not considered certified until its native build, runtime smoke
tests, desktop tests, and clean-machine installer checks pass.
Source repository: [Sakeerin/StackCabin](https://github.com/Sakeerin/StackCabin).
Production releases remain subject to the release gates below.

## First project

1. Choose **New project** or **Import project** and select a folder.
2. Choose a starter template or review the detected project type. Select its PHP and
   Node.js versions before creating or importing the project. Changing a version
   updates the setup review and clears trust. You can grant trust later.
3. In the project overview choose **Set up runtimes**.
4. Trust the project in Configuration, then choose **Install dependencies**.
5. Choose **Start** and open its local URL. Use Logs for command output.
6. Optionally create an SQLite, MariaDB, or PostgreSQL database in the Database tab.

On import, an existing `stackcabin.json` provides the saved runtime selections.
For other projects, StackCabin reads a numeric Node.js version from `.nvmrc`
first, then `.node-version`, and a PHP version from `.php-version` in the
selected folder. Values such as `22`, `v22.12.0` and `8.4` appear in the review.
If neither file supplies a usable Node.js version (for example, `lts/*`),
the preset supplies the default. You can change an unavailable version before setup.

Framework installers may require an internet connection. Dependencies containing
native extensions may additionally need the platform's compiler toolchain; the
application does not claim to replace arbitrary third-party build tools.
Imported scripts execute with the current user's privileges and must be reviewed.

## Offline runtime packs

```sh
node scripts/offline-pack.mjs --platform=windows --arch=x64 --dev
```

Choose the resulting `artifacts/offline-windows-x64` folder in **Runtimes > Install
from offline pack**. It must match the catalog embedded in the application.
StackCabin checks the files for your platform against the app's signed hashes
without installing or downloading anything. Each card distinguishes a verified
file, a missing file, a size/hash mismatch and a file that cannot be read.
Use **Choose runtimes** to review all verified versions that are still missing
on this machine. Select the ones you want and choose **Install selected**.
StackCabin checks every selected file again before installing the first tool.
If a later copy fails or you cancel, completed installations remain available.
Replace any damaged files and choose **Check again** to retry the remaining
versions. The offline folder also applies to
**Set up runtimes** in projects until you choose **Use downloads** or quit.
Project setup requires every uninstalled runtime to pass the check. Installation
verifies the bytes again before updating the cache. Package managers may still
need network access for project dependencies.

To reuse downloads on another machine, choose **Runtimes > Export cached
runtimes** and select a destination outside the app data directory. StackCabin
creates a new folder containing only cached archives that match the signed
catalog for this OS and architecture. Expand **Show file status** to see
which versions were included or skipped. Previously removed tools may still
have cached archives. An empty cache produces no folder.

Copy the entire new folder to a matching machine and choose **Install from
offline pack** there. The receiving app rechecks each archive against its
own catalog. Exporting leaves your current install source unchanged. The
folder excludes the desktop installer, project files, credentials, databases
and npm/Composer dependencies.

To reclaim space, open **Runtimes > Manage download cache**. Review the
archive sizes, select the files you want to remove and choose **Delete selected
archives**. Nothing is selected initially. Installed tools, project files and
exported copies remain in place. Export first if you will need the archives
offline. A shared archive appears once, with all its matching versions.
Only files named by this platform's current catalog are listed. If a file
changes or removal is interrupted, reopen the dialog to review what remains.

The output must be a new folder, even if an existing folder is empty. To retain
an earlier pack and assemble only from cached archives, use an existing parent
directory and a new output name:

```sh
node scripts/offline-pack.mjs --platform=windows --arch=x64 --dev --offline --cache=artifacts/offline-windows-x64 --output=artifacts/offline-windows-x64-new
```

Assembly verifies the signed catalog, archive checksums and known sizes in a
temporary folder, then copies verified bytes into the exclusively created output.
`RUNTIME_PACK_RECEIPT.json` is written last. It covers the four catalog controls
and runtime archives; it is a completion record, not a release signature or an
installer/prerequisite manifest. Interrupted operations clean their own partial
files; unexpected or replaced files are preserved. `--offline` fails on missing
or damaged cache entries without fetching replacements. Cache entries may be
named by archive SHA-256 or the publisher cache's URL SHA-256.

Online pack assembly streams archive chunks to the staging file and hashes them
without buffering the complete download. It validates declared/actual lengths,
uses bounded HTTPS redirects and cancels stalled transfers. The same mandatory
catalog checksum still decides whether an archive can enter the completed pack.

The pack contains runtime archives, not arbitrary npm/Composer dependencies.
Running an existing project offline requires its dependencies to already be
installed for the target OS. See [release preparation](docs/RELEASING.md) for
WebView2, Visual C++, Linux libraries, signing, and clean-machine checks.

After building the Windows installer, assemble the complete development bundle:

```powershell
./scripts/windows-offline-bundle.ps1
```

This adds the installer, Microsoft-signed WebView2 standalone/Visual C++ payloads,
an integrity manifest, notices, and `Install.cmd`. It prepares files without
installing software on the build machine. For a downloaded matching installer,
pass `-Installer <path>` and optionally `-InstallerSha256 <verified SHA256>`.
Assembly checks the checkout's signed catalog and every Windows archive, then
publishes the complete manifest after copying the payloads.

Verify the complete folder without installing anything (Windows PowerShell 5.1):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./artifacts/offline-windows-x64/Install-StackCabin.ps1 -CheckOnly
```

This returns JSON with file integrity, runtime count, and installed Visual C++ /
WebView2 versions. Node.js is not needed on the target computer. Both verification
and installation reject missing, damaged or mixed payloads before running a
prerequisite installer. Run `Install.cmd` to install, then select the bundle folder
in StackCabin's offline runtime picker.

The local hash manifest detects file damage; it is not a release signature.
The application independently verifies its trusted signed runtime catalog.

To create a downloadable complete folder on GitHub, run
**Build and verify the Windows offline bundle** in Actions and enter the run ID
of a successful **Build and verify development installers** run. The workflow
rejects a different catalog, fork, failed build or changed application inputs,
then verifies the downloaded installer checksum and all offline payloads.
It runs `-CheckOnly` under Windows PowerShell 5.1 with no developer tools on PATH.
The packaging job does not execute installers. A separate disposable Windows
job downloads the produced artifact, installs it at a Thai/space path, and opens
the normal application as a standard user. It installs all managed tools from
the downloaded pack, checks concurrent PHP/Node HTTP and database dump/restore,
then verifies the installed app preserves the existing project/database fixture.
The job uses system-only PATH and unreachable online proxies. Hosted runners
have preinstalled software; clean-machine and disconnected-VM acceptance remain
release gates. Evidence is in `windows-offline-installation-evidence`.

Download `development-offline-windows-x64` from the completed run; retention is
seven days. Extract it and keep `offline-windows-x64/` together. Its sibling
`offline-evidence/` records both source commits, the manifest checksum and the
preflight report. If the original installer artifact expired or application inputs
changed, build a new normal Windows installer and use that new run ID.
The small `windows-offline-verification` artifact also includes
`ARTIFACT_RECEIPT.json` with the complete downloadable ZIP's SHA-256 and URL.

To install to a chosen local Windows folder, the bundle wrapper accepts
`-InstallDirectory <absolute path>` and `-Silent`. Silent applies to the StackCabin
setup; Microsoft prerequisites can still request administrator approval or a
restart. `-CheckOnly` cannot be combined with installation options.

## Review project setup

Creating or importing a project shows its selected runtime versions, dependency
commands and processes before you grant trust. The same review is available in
Configuration and before runtime/dependency installation. Inspection does not
execute project scripts or install tools. Trust defaults to off; cancelling a
review keeps the project and installed runtimes unchanged.

Runtime setup checks the complete package list before downloading anything.
Unavailable platform packages are shown explicitly. Laravel's review explains
its temporary generation folder and the conditional npm command chosen from the
generated lockfile. Dependency preparation waits for explicit trust to be saved.
For npm projects, StackCabin selects `npm ci` when the project folder contains
`package-lock.json` or `npm-shrinkwrap.json`. With neither file it selects `npm install`.

### Project environment variables

Stop the project and open **Configuration → Environment variables → Add variable**.
Enter a name such as `APP_ENV` and a value such as `local`. Empty strings, spaces,
and multiline text are supported. **Edit JSON** shows all values together.
Switch back with **Edit as rows** to mask populated values individually.
Correct invalid or duplicate names before switching modes or saving. On Windows,
`APP_ENV` and `app_env` are the same name. Review the updated plan and choose
**Save changes**. Saving a variable does not require granting trust.

**Keep passwords and tokens out of these fields.** Masking only changes the display.
StackCabin writes the values as plain text in the project's `stackcabin.json`.

## Tests

```sh
npm test
node --test .github/tests/offline-runtime-pack.test.mjs
node --test scripts/test-windows-offline-bundle.mjs
node --test scripts/test-offline-installer-source.mjs
cargo test -p stackcabin-core
npm run types
npm run desktop:test:build
npm run test:desktop
npm run test:lifecycle    # Native close/tray/Quit/crash checks after the E2E build
```

The ignored `http_worker`, `http_parent`, `lifecycle_fixture`, and
`dependency_fixture` Rust tests are
child-process fixtures launched by lifecycle tests. The owner-crash test starts
two independent process trees and a separate HTTP server, kills only their
supervisor host, then checks actual process exit, closed ports and the separate
server's continued health. Run it alone with
`cargo test -p stackcabin-core --test owner_lifecycle`.
Desktop WebDriver is compiled
only with the `e2e` feature and is absent from normal application builds.
The restore test creates two SQLite backups, selects the older one, retries
after a destination collision and checks both projects' files and database rows.
Only folder selection uses a test-provided path. The native picker is covered
by the [manual acceptance checklist](docs/VM_ACCEPTANCE.md).
The desktop recovery test starts two managed Node.js processes behind Caddy,
lets one exit, then exercises Restart and Stop from the Projects list. It
downloads the pinned Node.js and Caddy archives into the test workspace.
Set `STACKCABIN_E2E_OFFLINE` to the matching platform's offline runtime
directory to run the same test with local archives.

The lifecycle probe opens four isolated application sessions. It checks native
close-to-tray and restore, close without tray, repeated Quit during pending
shutdown, and abrupt application termination while an owned HTTP service runs.
An unrelated server must remain healthy. Test commands, the shutdown barrier and
the bounded HTTP fixture exist only with the `e2e` feature. JSON evidence is saved
under `artifacts/desktop-lifecycle-*.json`; each temporary workspace is removed.
Actual tray-menu pointer interaction and clean-machine checks remain in the
[VM checklist](docs/VM_ACCEPTANCE.md).

Quit closes admission for new project, runtime, service and metadata operations.
It cancels active or queued runtime installs and dependency commands, waits for
their cleanup, and lets already accepted backup/restore and database operations
finish before stopping services. Project preparation shares cancellation across
Composer/npm stages; failed Laravel generation removes its temporary tree while
keeping the original project. The lifecycle probe's busy session verifies that
late IPC writes fail and an accepted SQLite settings write finishes before exit.

Real runtime acceptance tests use an explicit disposable workspace:

```powershell
$env:STACKCABIN_SMOKE_DIR = "$PWD/.local/native-smoke"
$env:STACKCABIN_SMOKE_COMPONENTS = "node,caddy,php,cacert,composer"
cargo run -p stackcabin-core --example native-smoke
```

Add `mariadb,postgres` to test managed server provisioning and database backup/
restore once verified packages for the target platform are in the catalog.
`STACKCABIN_DATA_DIR` can isolate a desktop test session from your personal data.

For real browser HMR checks, run `framework-smoke` first, then run the
`hmr-session` example with the same disposable `STACKCABIN_SMOKE_DIR`.
Its `hmr-session.json` lists the React/Vue/Next URLs and fixture folders.
Edit their source and verify that browser state survives updates; Ctrl+C stops
all owned servers. Set `STACKCABIN_HMR_FRESH_REACT=1` to prepare a new React fixture.
The fixture directories must be trusted and inside that workspace's `projects/`.

To exercise all managed Windows tools from the offline pack in a fresh data directory:

```powershell
$env:STACKCABIN_SMOKE_DIR = "$PWD/.local/offline-acceptance"
$env:STACKCABIN_SMOKE_COMPONENTS = "node,caddy,php,cacert,composer,pnpm,yarn,mariadb,postgres"
$env:STACKCABIN_OFFLINE_DIR = "$PWD/artifacts/offline-windows-x64"
cargo run -p stackcabin-core --example native-smoke
```

## Source layout

- `src/`: desktop UI, generated Rust/TypeScript interfaces, and frontend tests.
- `crates/core/`: projects, catalog verification, installer, process supervisor,
  Caddy routing, database adapters, backups, and native integration tests.
- `src-tauri/`: desktop commands, application lifecycle, capabilities, and tray.
- `scripts/`: catalog/offline tooling and relocatable Unix runtime builds.
- `.github/workflows/`: cross-platform checks, runtime builds, and gated packaging.

[Architecture and contracts](docs/ARCHITECTURE.md) ·
[Release preparation](docs/RELEASING.md) · [MIT license](LICENSE)

[Clean-machine VM acceptance and portable runtime QA kits](docs/VM_ACCEPTANCE.md)

[Unix QA desktop installers with matching offline runtimes](docs/QA_DESKTOP.md)
are built by the manual `Build Unix QA desktop installers with offline runtimes`
workflow. StackCabin QA has its own executable, metadata and credential namespace;
its internal development catalog includes the reviewed Unix PHP/database packs.
The normal preview catalog and production release gates remain unchanged.

[Packaged upgrade acceptance](docs/UPGRADE_ACCEPTANCE.md) checks existing project,
runtime, database, settings and backup preservation with an unpublished QA candidate.
