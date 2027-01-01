use stackcabin_core::{models::*, project, runtime, store, AppCore};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    sync::Arc,
};
use tempfile::TempDir;

fn core(temp: &TempDir) -> AppCore {
    AppCore::new(temp.path().join("app-data"), Arc::new(|_| {})).unwrap()
}

#[cfg(windows)]
#[test]
fn readonly_metadata_keeps_data_and_reports_the_sqlite_error_code() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("metadata ทดสอบ");
    let store = store::Store::open(&root).unwrap();
    store
        .save_settings(&Settings {
            language: "th".into(),
            ..Settings::default()
        })
        .unwrap();
    drop(store);
    let database = root.join("stackcabin.sqlite");
    let before = std::fs::read(&database).unwrap();
    let original = std::fs::metadata(&database).unwrap().permissions();
    let mut readonly = original.clone();
    readonly.set_readonly(true);
    std::fs::set_permissions(&database, readonly).unwrap();
    let error = store::Store::open(&root).err();
    std::fs::set_permissions(&database, original).unwrap();
    let message = error
        .expect("A readonly database must not be reinitialized")
        .to_string();
    assert!(message.contains("metadata ทดสอบ"), "{message}");
    assert!(
        message.contains("ReadOnly") && message.contains("extended_code:"),
        "{message}"
    );
    assert_eq!(std::fs::read(database).unwrap(), before);
}

#[test]
fn every_starter_can_be_detected_without_executing_code() {
    let temp = TempDir::new().unwrap();
    for preset in [
        Preset::Static,
        Preset::Php,
        Preset::Node,
        Preset::Express,
        Preset::Vue,
        Preset::React,
        Preset::Nest,
        Preset::Next,
    ] {
        let name = format!("project-{preset:?}");
        let path = temp.path().join(&name);
        project::create_files(&path, &name, &preset).unwrap();
        let detected = project::detect(&path).unwrap();
        assert_eq!(detected.preset, preset);
        project::validate_spec(&detected).unwrap();
    }
}
#[test]
fn detect_laravel_with_vite_retains_both_processes() {
    let temp = TempDir::new().unwrap();
    std::fs::write(temp.path().join("artisan"), "").unwrap();
    std::fs::write(
        temp.path().join("package.json"),
        r#"{"scripts":{"dev":"vite"},"devDependencies":{"vite":"^6"}}"#,
    )
    .unwrap();
    let detected = project::detect(temp.path()).unwrap();
    assert_eq!(detected.preset, Preset::Laravel);
    assert_eq!(detected.processes.len(), 2);
    assert_eq!(detected.runtimes.len(), 2);
}
#[test]
fn registration_preserves_unicode_paths_and_source_when_forgotten() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let project = core
        .create(temp.path(), "โปรเจกต์ ทดสอบ", Preset::Node, false)
        .unwrap();
    assert!(!project.trusted);
    assert!(std::path::Path::new(&project.path)
        .join("server.mjs")
        .exists());
    assert!(core
        .import(
            std::path::Path::new(&project.path),
            project.spec.clone(),
            true
        )
        .is_err());
    core.store.forget(&project.id).unwrap();
    assert!(core.store.projects().unwrap().is_empty());
    assert!(std::path::Path::new(&project.path)
        .join("server.mjs")
        .exists());
}
#[test]
fn environment_validation_preserves_values_and_rejects_invalid_process_input() {
    let mut spec = project::default_spec("local", Preset::Node);
    spec.environment
        .insert("MESSAGE".into(), "  ทดสอบ=ok\nline 2  ".into());
    spec.environment.insert("EMPTY".into(), String::new());
    project::validate_spec(&spec).unwrap();
    spec.environment.insert("message".into(), "another".into());
    assert_eq!(project::validate_spec(&spec).is_ok(), !cfg!(windows));
    spec.environment.remove("message");
    spec.environment
        .insert("BAD".into(), "keep-private\0suffix".into());
    let error = project::validate_spec(&spec).unwrap_err().to_string();
    assert!(error.contains("BAD"));
    assert!(!error.contains("keep-private"));
}

#[test]
fn project_spec_rejects_path_escape_shell_tools_and_reserved_environment() {
    let mut spec = project::default_spec("safe", Preset::Node);
    spec.processes[0].cwd = "../outside".into();
    assert!(project::validate_spec(&spec).is_err());
    spec.processes[0].cwd = ".".into();
    spec.processes[0].tool = "powershell".into();
    assert!(project::validate_spec(&spec).is_err());
    spec.processes[0].tool = "node".into();
    spec.environment.insert("LD_PRELOAD".into(), "evil".into());
    assert!(project::validate_spec(&spec).is_err());
    spec.environment.clear();
    spec.environment
        .insert("pAtH".into(), "other-runtime".into());
    assert!(project::validate_spec(&spec).is_err());
    for path in ["../escape", "/absolute", "C:/escape", "folder\\..\\escape"] {
        assert!(store::safe_relative(path).is_err());
    }
}
#[test]
fn newer_metadata_schema_is_never_downgraded() {
    let temp = TempDir::new().unwrap();
    let db = rusqlite::Connection::open(temp.path().join("stackcabin.sqlite")).unwrap();
    db.execute_batch("PRAGMA user_version=2").unwrap();
    drop(db);
    assert!(store::Store::open(temp.path()).is_err());
}
#[cfg(windows)]
#[test]
fn postgres_compatibility_alias_preserves_unicode_storage() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("ข้อมูล ทดสอบ");
    std::fs::create_dir(&root).unwrap();
    let alias = stackcabin_core::database::postgres_compatible_root(&root).unwrap();
    assert!(alias.as_os_str().is_ascii());
    std::fs::write(alias.join("probe.txt"), "same data").unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("probe.txt")).unwrap(),
        "same data"
    );
    assert_eq!(
        stackcabin_core::database::postgres_compatible_root(&root).unwrap(),
        alias
    );
    junction::delete(&alias).unwrap();
    assert!(root.join("probe.txt").exists());
}
#[test]
fn atomic_settings_replacement_retains_valid_json() {
    let temp = TempDir::new().unwrap();
    let path = temp.path().join("settings.json");
    store::atomic_write(&path, b"{\"one\":1}").unwrap();
    store::atomic_write(&path, b"{\"two\":2}").unwrap();
    assert_eq!(std::fs::read_to_string(path).unwrap(), "{\"two\":2}");
}
#[test]
fn signed_catalog_rejects_tampering() {
    let bytes = include_bytes!("../../../runtime-catalog/catalog.json");
    let signature = include_str!("../../../runtime-catalog/catalog.sig");
    let key = include_str!("../../../runtime-catalog/public-key.txt");
    runtime::verify_catalog(bytes, signature, key).unwrap();
    let mut tampered = bytes.to_vec();
    tampered.push(b' ');
    assert!(runtime::verify_catalog(&tampered, signature, key).is_err());
}
#[test]
fn archived_php_keeps_the_exact_filename_and_official_https_origin() {
    let url = "https://downloads.php.net/~windows/releases/php-8.5.12-nts-Win32-vs17-x64.zip";
    assert_eq!(
        runtime::php_archive_url(url).as_deref(),
        Some("https://downloads.php.net/~windows/releases/archives/php-8.5.12-nts-Win32-vs17-x64.zip")
    );
    for invalid in [
        "http://downloads.php.net/~windows/releases/php-8.5.12.zip",
        "https://downloads.php.net.evil.test/~windows/releases/php-8.5.12.zip",
        "https://user@downloads.php.net/~windows/releases/php-8.5.12.zip",
        "https://downloads.php.net/~windows/releases/php-8.5.12.zip?token=value",
        "https://downloads.php.net/~windows/releases/archives/php-8.5.12.zip",
    ] {
        assert!(runtime::php_archive_url(invalid).is_none());
    }
}
#[cfg(unix)]
#[test]
fn zip_restore_strips_privileged_mode_bits_and_rejects_symbolic_links() {
    use std::os::unix::fs::PermissionsExt;
    let temp = TempDir::new().unwrap();
    for mode in [0o106755u32, 0o120777] {
        let archive = temp.path().join(format!("mode-{mode:o}.zip"));
        let mut writer = zip::ZipWriter::new(std::fs::File::create(&archive).unwrap());
        writer
            .start_file(
                "payload",
                zip::write::SimpleFileOptions::default().unix_permissions(0o755),
            )
            .unwrap();
        writer.write_all(b"ordinary file bytes").unwrap();
        writer.finish().unwrap();
        // FileOptions intentionally masks special bits. Patch the untrusted ZIP
        // header so extraction is tested against modes a foreign tool can emit.
        let mut bytes = std::fs::read(&archive).unwrap();
        let central: Vec<_> = bytes
            .windows(4)
            .enumerate()
            .filter(|(_, magic)| *magic == b"PK\x01\x02")
            .map(|(offset, _)| offset)
            .collect();
        assert_eq!(central.len(), 1);
        let offset = central[0];
        bytes[offset + 5] = 3; // Unix creator, high byte of version-made-by.
        bytes[offset + 38..offset + 42].copy_from_slice(&((mode << 16) | 0x20).to_le_bytes());
        std::fs::write(&archive, bytes).unwrap();
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&archive).unwrap()).unwrap();
        assert_eq!(zip.by_index(0).unwrap().unix_mode(), Some(mode));
        let output = temp.path().join(format!("out-{mode:o}"));
        std::fs::create_dir(&output).unwrap();
        let result = runtime::extract_archive(&archive, &output, "zip", 0);
        if mode & 0o170000 == 0o120000 {
            assert!(result.is_err());
            assert!(!output.join("payload").exists());
        } else {
            result.unwrap();
            assert_eq!(
                std::fs::read(output.join("payload")).unwrap(),
                b"ordinary file bytes"
            );
            assert_eq!(
                output
                    .join("payload")
                    .metadata()
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o7777,
                0o755
            );
        }
    }
}
#[test]
fn corrupted_archives_and_path_traversal_are_rejected() {
    let temp = TempDir::new().unwrap();
    let archive = temp.path().join("evil.zip");
    let mut writer = zip::ZipWriter::new(std::fs::File::create(&archive).unwrap());
    writer
        .start_file("../escaped", zip::write::SimpleFileOptions::default())
        .unwrap();
    writer.write_all(b"bad").unwrap();
    writer.finish().unwrap();
    let output = temp.path().join("out");
    std::fs::create_dir(&output).unwrap();
    assert!(runtime::extract_archive(&archive, &output, "zip", 0).is_err());
    assert!(!temp.path().join("escaped").exists());
    assert!(runtime::verify_checksum(&archive, &"0".repeat(64)).is_err());
}
#[tokio::test]
async fn untrusted_project_never_executes_and_missing_runtime_never_reports_running() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let project = core
        .create(temp.path(), "not-trusted", Preset::Node, false)
        .unwrap();
    assert!(core
        .start_project(&project.id)
        .await
        .unwrap_err()
        .to_string()
        .contains("Trust"));
    assert!(core.supervisor.statuses().await.is_empty());
    let mut trusted = project.clone();
    trusted.trusted = true;
    core.store.save_project(&trusted).unwrap();
    assert!(core.start_project(&project.id).await.is_err());
    assert!(!core.supervisor.is_active(&project.id).await);
}
#[tokio::test]
async fn failed_backup_cleans_staging_and_can_be_retried_without_losing_source() {
    use std::sync::atomic::{AtomicBool, Ordering};

    let temp = TempDir::new().unwrap();
    let source = temp.path().join("source ทดสอบ");
    let moved = temp.path().join("source moved ทดสอบ");
    let move_source = source.clone();
    let move_destination = moved.clone();
    let fail_once = AtomicBool::new(true);
    let core = AppCore::new(
        temp.path().join("app-data"),
        Arc::new(move |event| {
            if event.message == "Archiving project files; secrets and dependencies are excluded"
                && fail_once.swap(false, Ordering::SeqCst)
            {
                std::fs::rename(&move_source, &move_destination).unwrap();
            }
        }),
    )
    .unwrap();
    let project = core
        .create(temp.path(), "source ทดสอบ", Preset::Static, true)
        .unwrap();
    std::fs::write(source.join("notes.txt"), b"keep my source").unwrap();
    let other_staging = core.store.root.join("staging/unrelated.part");
    std::fs::write(&other_staging, b"another operation's data").unwrap();

    assert!(core.backup(&project.id, "failed-backup").await.is_err());
    assert!(core.backups.list().unwrap().is_empty());
    assert_eq!(
        std::fs::read_dir(core.store.root.join("staging"))
            .unwrap()
            .count(),
        1
    );
    assert_eq!(
        std::fs::read(&other_staging).unwrap(),
        b"another operation's data"
    );
    assert_eq!(
        std::fs::read(moved.join("notes.txt")).unwrap(),
        b"keep my source"
    );
    assert!(core.store.project(&project.id).is_ok());

    std::fs::rename(moved, &source).unwrap();
    let backup = core.backup(&project.id, "retry-backup").await.unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(backup.path).unwrap()).unwrap();
    let mut content = String::new();
    zip.by_name("project/notes.txt")
        .unwrap()
        .read_to_string(&mut content)
        .unwrap();
    assert_eq!(content, "keep my source");
    assert_eq!(core.backups.list().unwrap().len(), 1);
    assert_eq!(
        std::fs::read_dir(core.store.root.join("staging"))
            .unwrap()
            .count(),
        1
    );
}

#[tokio::test]
async fn exported_backup_keeps_exact_bytes_and_can_be_restored() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let project = core
        .create(temp.path(), "source", Preset::Static, true)
        .unwrap();
    let backup = core.backup(&project.id, "backup-for-export").await.unwrap();
    let output = temp.path().join("exported ทดสอบ");
    std::fs::create_dir(&output).unwrap();
    let destination = output.join("สำรองข้อมูล.zip");
    core.backups.export(&backup.id, &destination).unwrap();
    assert_eq!(
        std::fs::read(&destination).unwrap(),
        std::fs::read(&backup.path).unwrap()
    );
    assert_eq!(std::fs::read_dir(&output).unwrap().count(), 1);
    assert!(core.backups.export(&backup.id, &destination).is_err());
    assert_eq!(
        std::fs::read(&destination).unwrap(),
        std::fs::read(&backup.path).unwrap()
    );
    let restored = core
        .restore(&destination, &temp.path().join("restored"), false)
        .await
        .unwrap();
    assert!(!restored.trusted);
    assert_eq!(
        std::fs::read(std::path::Path::new(&restored.path).join("index.html")).unwrap(),
        std::fs::read(std::path::Path::new(&project.path).join("index.html")).unwrap()
    );
}

#[tokio::test]
async fn sqlite_backup_is_consistent_excludes_secrets_and_restores_into_a_new_project() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let project = core
        .create(temp.path(), "original", Preset::Static, true)
        .unwrap();
    std::fs::write(
        std::path::Path::new(&project.path).join(".env"),
        "PASSWORD=secret",
    )
    .unwrap();
    let project = core
        .attach_database(&project.id, DatabaseEngine::Sqlite)
        .await
        .unwrap();
    let mut spec = project.spec.clone();
    spec.environment
        .insert("API_TOKEN".into(), "private-value".into());
    spec.environment
        .insert("APP_LABEL".into(), "public-label".into());
    let project = core.save_project(&project.id, spec, true).await.unwrap();
    let db = rusqlite::Connection::open(
        std::path::Path::new(&project.path).join("storage/stackcabin.sqlite"),
    )
    .unwrap();
    db.execute_batch("CREATE TABLE ideas(name TEXT); INSERT INTO ideas VALUES('hello cabin');")
        .unwrap();
    let backup = core.backup(&project.id, "test").await.unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&backup.path).unwrap()).unwrap();
    assert!(zip.by_name("project/.env").is_err());
    assert!(zip.by_name("database.dump").is_ok());
    for file in ["backup.json", "project/stackcabin.json"] {
        let mut content = String::new();
        zip.by_name(file)
            .unwrap()
            .read_to_string(&mut content)
            .unwrap();
        assert!(!content.contains("private-value"));
        assert!(content.contains("public-label"));
    }
    drop(zip);
    let destination = temp.path().join("restored");
    let restored = core
        .restore(std::path::Path::new(&backup.path), &destination, true)
        .await
        .unwrap();
    assert_ne!(restored.id, project.id);
    assert!(destination.join("index.html").exists());
    assert!(!destination.join(".env").exists());
    let restored_db =
        rusqlite::Connection::open(destination.join("storage/stackcabin.sqlite")).unwrap();
    let name: String = restored_db
        .query_row("SELECT name FROM ideas", [], |r| r.get(0))
        .unwrap();
    assert_eq!(name, "hello cabin");
    assert!(core
        .restore(std::path::Path::new(&backup.path), &destination, true)
        .await
        .is_err());
    assert!(destination.join("index.html").exists());
}

#[tokio::test]
async fn offline_runtime_checksum_failure_and_incomplete_install_are_recoverable() {
    use sha2::{Digest, Sha256};
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let offline = temp.path().join("offline");
    std::fs::create_dir(&offline).unwrap();
    let bytes = b"verified local fixture";
    let checksum = hex::encode(Sha256::digest(bytes));
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    manager.catalog.artifacts = vec![RuntimeArtifact {
        id: "fixture-1".into(),
        component: "fixture".into(),
        version: "1.0.0".into(),
        platform: runtime::PLATFORM.into(),
        arch: runtime::ARCH.into(),
        url: "https://example.invalid/fixture".into(),
        sha256: checksum.clone(),
        archive: "file".into(),
        strip_components: 0,
        executables: BTreeMap::from([("fixture".into(), "bin/fixture".into())]),
        license: "MIT".into(),
        source_url: "https://example.invalid/source".into(),
        size: bytes.len() as u64,
    }];
    std::fs::write(offline.join(&checksum), bytes).unwrap();
    let checks = manager
        .inspect_offline(offline.clone(), "inspect")
        .await
        .unwrap();
    assert_eq!(checks["fixture-1"], OfflineStatus::Verified);
    // A successful inspection does not authorize changed bytes at install time.
    std::fs::write(offline.join(&checksum), vec![0; bytes.len()]).unwrap();
    let cache = app.store.root.join("downloads").join(&checksum);
    std::fs::write(&cache, b"stale cache").unwrap();
    assert!(manager
        .install("fixture-1", "bad", Some(offline.clone()))
        .await
        .is_err());
    assert!(!manager.list()[0].installed);
    assert_eq!(std::fs::read(&cache).unwrap(), b"stale cache");
    assert_eq!(
        std::fs::read_dir(cache.parent().unwrap()).unwrap().count(),
        1
    );
    let incomplete = app.store.root.join("runtimes/fixture-1");
    std::fs::create_dir_all(&incomplete).unwrap();
    std::fs::write(incomplete.join("partial"), "interrupted installation").unwrap();
    std::fs::write(offline.join(&checksum), bytes).unwrap();
    manager
        .install("fixture-1", "retry", Some(offline))
        .await
        .unwrap();
    assert!(manager.list()[0].installed);
    assert_eq!(std::fs::read(&cache).unwrap(), bytes);
    assert!(!incomplete.join("partial").exists());
    assert_eq!(
        std::fs::read(manager.resolve("fixture", "1.0.0", "fixture").unwrap()).unwrap(),
        bytes
    );
}
fn offline_batch_fixture(
    manager: &mut runtime::RuntimeManager,
    pack: &std::path::Path,
) -> Vec<String> {
    use sha2::{Digest, Sha256};
    let fixture = manager.list()[0].artifact.clone();
    let ids: Vec<String> = ["first", "second"].map(String::from).into();
    manager.catalog.artifacts = ids
        .iter()
        .map(|id| {
            let mut item = fixture.clone();
            item.id = id.clone();
            item.archive = "file".into();
            item.executables = BTreeMap::from([("tool".into(), "bin/tool".into())]);
            item.size = id.len() as u64;
            item.sha256 = hex::encode(Sha256::digest(id.as_bytes()));
            std::fs::write(pack.join(&item.sha256), id).unwrap();
            item
        })
        .collect();
    ids
}

#[tokio::test]
async fn cache_cleanup_keeps_installed_tools_exported_files_and_unmanaged_data() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let cache = app.store.root.join("downloads");
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    let ids = offline_batch_fixture(&mut manager, temp.path());
    manager
        .install_offline_batch(temp.path().into(), ids, "prime")
        .await
        .unwrap();
    let mut shared = manager.catalog.artifacts[0].clone();
    shared.id = "shared".into();
    manager.catalog.artifacts.push(shared);
    let mut other = manager.catalog.artifacts[0].clone();
    other.platform = "other".into();
    other.sha256 = "a".repeat(64);
    manager.catalog.artifacts.push(other.clone());
    for name in ["inflight.part", "notes.txt", &other.sha256] {
        std::fs::write(cache.join(name), b"preserve").unwrap();
    }
    let entries = manager.cached_archives().unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].bytes, 5);
    assert_eq!(entries[1].bytes, 6);
    manager.clear_cached_archives(&entries[..1]).unwrap();
    assert_eq!(manager.cached_archives().unwrap(), entries[1..]);
    assert!(!cache.join(&entries[0].sha256).exists());
    assert!(manager.is_installed(&manager.catalog.artifacts[0]));
    assert_eq!(
        std::fs::read(temp.path().join(&entries[0].sha256)).unwrap(),
        b"first"
    );
    for name in ["inflight.part", "notes.txt", &other.sha256] {
        assert_eq!(std::fs::read(cache.join(name)).unwrap(), b"preserve");
    }
    manager.clear_cached_archives(&entries[1..]).unwrap();
    assert!(manager.cached_archives().unwrap().is_empty());
}

#[test]
fn cache_cleanup_rejects_unreviewed_or_changed_selections_before_deleting_anything() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let cache = app.store.root.join("downloads");
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    offline_batch_fixture(&mut manager, &cache);
    let entries = manager.cached_archives().unwrap();
    let mut invalid = entries.clone();
    invalid[1].sha256 = "../settings".into();
    let mut stale = entries.clone();
    stale[1].modified.push('1');
    for selection in [vec![], vec![entries[0].clone(); 2], invalid, stale] {
        assert!(manager.clear_cached_archives(&selection).is_err());
        assert_eq!(manager.cached_archives().unwrap(), entries);
    }
    let second = cache.join(&entries[1].sha256);
    std::fs::write(&second, b"replaced").unwrap();
    assert!(manager.clear_cached_archives(&entries).is_err());
    std::fs::remove_file(&second).unwrap();
    std::fs::create_dir(&second).unwrap();
    assert_eq!(manager.cached_archives().unwrap(), entries[..1]);
    assert!(manager.clear_cached_archives(&entries).is_err());
    assert!(second.is_dir());
    manager.catalog_error = Some("untrusted".into());
    assert!(manager.cached_archives().is_err());
    assert!(manager.clear_cached_archives(&entries[..1]).is_err());
    assert_eq!(
        std::fs::read(cache.join(&entries[0].sha256)).unwrap(),
        b"first"
    );
}

#[test]
fn cache_cleanup_refuses_a_redirected_download_directory() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let cache = app.store.root.join("downloads");
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    offline_batch_fixture(&mut manager, &cache);
    let entries = manager.cached_archives().unwrap();
    let outside = temp.path().join("other downloads");
    std::fs::rename(&cache, &outside).unwrap();
    #[cfg(windows)]
    junction::create(&outside, &cache).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &cache).unwrap();
    assert!(manager.cached_archives().is_err());
    assert!(manager.clear_cached_archives(&entries).is_err());
    assert_eq!(
        std::fs::read(outside.join(&entries[0].sha256)).unwrap(),
        b"first"
    );
    #[cfg(windows)]
    junction::delete(&cache).unwrap();
}

#[tokio::test]
async fn offline_batch_preflights_every_selection_before_installing_and_skips_installed() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let pack = temp.path().join("ชุดทดสอบ offline");
    std::fs::create_dir(&pack).unwrap();
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    let ids = offline_batch_fixture(&mut manager, &pack);
    for selection in [
        vec![],
        vec!["first".into(), "absent".into()],
        vec!["second".into(), "second".into()],
    ] {
        assert!(manager
            .install_offline_batch(pack.clone(), selection, "batch")
            .await
            .is_err());
    }
    let second = pack.join(&manager.catalog.artifacts[1].sha256);
    std::fs::write(&second, b"broken").unwrap();
    let error = manager
        .install_offline_batch(pack.clone(), ids.clone(), "batch")
        .await
        .unwrap_err();
    assert!(error.to_string().contains("second"));
    for folder in ["downloads", "runtimes", "staging"] {
        assert_eq!(
            std::fs::read_dir(app.store.root.join(folder))
                .unwrap()
                .count(),
            0
        );
    }
    std::fs::write(&second, b"second").unwrap();
    manager
        .install_offline_batch(pack.clone(), ids.clone(), "batch")
        .await
        .unwrap();
    assert!(manager.list().iter().all(|r| r.installed));
    std::fs::remove_file(second).unwrap();
    manager
        .install_offline_batch(pack, ids, "already-installed")
        .await
        .unwrap();
}

#[tokio::test]
async fn offline_batch_rechecks_bytes_changed_after_preflight() {
    use sha2::{Digest, Sha256};
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let first = hex::encode(Sha256::digest(b"first"));
    let source = temp.path().join(&first);
    let cached = app.store.root.join("downloads").join(&first);
    std::fs::write(&cached, b"first").unwrap();
    let mut manager = runtime::RuntimeManager::new(
        app.store.root.clone(),
        Arc::new(move |event| {
            if event.progress == Some(30.0) {
                std::fs::write(&source, b"other").unwrap();
            }
        }),
    );
    let ids = offline_batch_fixture(&mut manager, temp.path());
    let error = manager
        .install_offline_batch(temp.path().to_owned(), ids, "changed")
        .await
        .unwrap_err();
    assert!(error.to_string().contains("first"));
    assert_eq!(std::fs::read(cached).unwrap(), b"first");
    assert!(manager.list().iter().all(|r| !r.installed));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn offline_batch_cancel_keeps_completed_tools_and_never_starts_the_next() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = std::sync::Mutex::new(Some(tx));
    let (release, wait) = std::sync::mpsc::channel();
    let wait = std::sync::Mutex::new(wait);
    let mut manager = runtime::RuntimeManager::new(
        app.store.root.clone(),
        Arc::new(move |event| {
            if event.kind == "complete" {
                if let Some(tx) = tx.lock().unwrap().take() {
                    tx.send(event.operation_id).unwrap();
                    wait.lock()
                        .unwrap()
                        .recv_timeout(std::time::Duration::from_secs(10))
                        .unwrap();
                }
            }
        }),
    );
    let ids = offline_batch_fixture(&mut manager, temp.path());
    let manager = Arc::new(manager);
    let handle = tokio::spawn({
        let manager = manager.clone();
        let folder = temp.path().to_owned();
        async move { manager.install_offline_batch(folder, ids, "batch").await }
    });
    assert_eq!(rx.await.unwrap(), "batch");
    assert!(manager
        .cached_archives()
        .unwrap_err()
        .to_string()
        .contains("in progress"));
    manager.cancel("batch").await;
    release.send(()).unwrap();
    assert!(handle
        .await
        .unwrap()
        .unwrap_err()
        .to_string()
        .contains("cancelled"));
    assert!(manager.is_installed(&manager.catalog.artifacts[0]));
    assert!(!manager.is_installed(&manager.catalog.artifacts[1]));
}

#[tokio::test]
async fn offline_export_transfers_only_verified_platform_archives_into_a_new_folder() {
    use sha2::{Digest, Sha256};
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let cache = app.store.root.join("downloads");
    let parent = temp.path().join("โฟลเดอร์ test");
    std::fs::create_dir(&parent).unwrap();
    let mut manager = runtime::RuntimeManager::new(app.store.root.clone(), Arc::new(|_| {}));
    let fixture = manager.list()[0].artifact.clone();
    manager.catalog.artifacts.clear();
    for id in [
        "valid",
        "duplicate",
        "missing",
        "damaged",
        "foreign",
        "unreadable",
    ] {
        let mut a = fixture.clone();
        a.id = id.into();
        let bytes = if id == "duplicate" {
            b"valid".as_slice()
        } else {
            id.as_bytes()
        };
        a.sha256 = hex::encode(Sha256::digest(bytes));
        a.size = bytes.len() as u64;
        a.archive = "file".into();
        a.executables = BTreeMap::from([("tool".into(), "bin/tool".into())]);
        let path = cache.join(&a.sha256);
        if id == "foreign" {
            a.arch = "foreign".into();
        }
        match id {
            "missing" => {}
            "damaged" => std::fs::write(path, b"changed").unwrap(),
            "unreadable" => std::fs::create_dir(path).unwrap(),
            _ => std::fs::write(path, bytes).unwrap(),
        }
        manager.catalog.artifacts.push(a);
    }
    std::fs::write(cache.join(".env"), b"secret").unwrap();
    std::fs::write(parent.join("existing"), b"keep").unwrap();
    assert!(manager
        .export_offline(cache.clone(), "nested")
        .await
        .is_err());
    let exported = manager
        .export_offline(parent.clone(), "transfer")
        .await
        .unwrap();
    assert_eq!(exported.checks.len(), 5);
    assert_eq!(exported.checks["valid"], OfflineStatus::Verified);
    assert_eq!(exported.checks["duplicate"], OfflineStatus::Verified);
    assert_eq!(exported.checks["damaged"], OfflineStatus::Damaged);
    assert_eq!(exported.checks["missing"], OfflineStatus::Missing);
    assert_eq!(exported.checks["unreadable"], OfflineStatus::Unreadable);
    let output = std::path::PathBuf::from(exported.folder.unwrap());
    assert_eq!(std::fs::read_dir(&output).unwrap().count(), 1);
    let next = TempDir::new().unwrap();
    let next_app = core(&next);
    let mut receiver = runtime::RuntimeManager::new(next_app.store.root.clone(), Arc::new(|_| {}));
    receiver.catalog = manager.catalog.clone();
    receiver
        .install("valid", "install", Some(output.clone()))
        .await
        .unwrap();
    assert!(receiver.is_installed(&manager.catalog.artifacts[0]));
    let second = manager
        .export_offline(parent.clone(), "again")
        .await
        .unwrap();
    assert_ne!(Some(output.to_str().unwrap()), second.folder.as_deref());
    assert_eq!(std::fs::read(parent.join("existing")).unwrap(), b"keep");
}

#[tokio::test]
async fn offline_export_publishes_nothing_on_empty_cache_or_cancellation() {
    let temp = TempDir::new().unwrap();
    let app = core(&temp);
    let parent = temp.path().join("empty");
    std::fs::create_dir(&parent).unwrap();
    let result = app
        .runtimes
        .export_offline(parent.clone(), "empty")
        .await
        .unwrap();
    assert!(result.folder.is_none());
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = std::sync::Mutex::new(Some(tx));
    let (release, wait) = std::sync::mpsc::channel();
    let wait = std::sync::Mutex::new(wait);
    let mut manager = runtime::RuntimeManager::new(
        app.store.root.clone(),
        Arc::new(move |_| {
            if let Some(tx) = tx.lock().unwrap().take() {
                tx.send(()).unwrap();
                wait.lock()
                    .unwrap()
                    .recv_timeout(std::time::Duration::from_secs(10))
                    .unwrap();
            }
        }),
    );
    let mut artifact = manager.list()[0].artifact.clone();
    use sha2::{Digest, Sha256};
    artifact.sha256 = hex::encode(Sha256::digest(b"content"));
    artifact.size = 7;
    std::fs::write(
        app.store.root.join("downloads").join(&artifact.sha256),
        b"content",
    )
    .unwrap();
    manager.catalog.artifacts = vec![artifact];
    let manager = Arc::new(manager);
    let export = tokio::spawn({
        let parent = parent.clone();
        let manager = manager.clone();
        async move { manager.export_offline(parent, "export").await }
    });
    rx.await.unwrap();
    manager.cancel("export").await;
    release.send(()).unwrap();
    assert!(export
        .await
        .unwrap()
        .unwrap_err()
        .to_string()
        .contains("cancelled"));
    assert_eq!(std::fs::read_dir(parent).unwrap().count(), 0);
}

#[tokio::test]
async fn offline_inspection_is_read_only_and_uses_only_the_embedded_platform_catalog() {
    use sha2::{Digest, Sha256};
    let temp = TempDir::new().unwrap();
    let pack = temp.path().join("ชุดทดสอบ offline");
    std::fs::create_dir(&pack).unwrap();
    let root = temp.path().join("unused-data");
    let mut manager = runtime::RuntimeManager::new(root.clone(), Arc::new(|_| {}));
    let fixture = manager.list()[0].artifact.clone();
    let bytes = b"known bytes";
    std::fs::write(pack.join("catalog.json"), b"untrusted metadata").unwrap();
    manager.catalog.artifacts.clear();
    for id in [
        "verified",
        "missing",
        "wrong-size",
        "wrong-hash",
        "unreadable",
        "other-platform",
    ] {
        let mut a = fixture.clone();
        a.id = id.into();
        a.sha256 = hex::encode(Sha256::digest(if id == "verified" {
            bytes.as_slice()
        } else {
            id.as_bytes()
        }));
        a.size = 0;
        let file = pack.join(&a.sha256);
        match id {
            "other-platform" => a.arch = "foreign".into(),
            "unreadable" => std::fs::create_dir(file).unwrap(),
            "missing" => {}
            "wrong-size" => {
                a.size = 1;
                std::fs::write(file, id).unwrap();
            }
            _ => std::fs::write(file, bytes).unwrap(),
        }
        manager.catalog.artifacts.push(a);
    }
    let checks = manager
        .inspect_offline(pack.clone(), "check")
        .await
        .unwrap();
    assert_eq!(checks.len(), 5);
    assert_eq!(checks["verified"], OfflineStatus::Verified);
    assert_eq!(checks["missing"], OfflineStatus::Missing);
    assert_eq!(checks["wrong-size"], OfflineStatus::Damaged);
    assert_eq!(checks["wrong-hash"], OfflineStatus::Damaged);
    assert_eq!(checks["unreadable"], OfflineStatus::Unreadable);
    assert!(!root.exists());
    assert_eq!(std::fs::read_dir(&pack).unwrap().count(), 5);
    assert!(manager
        .inspect_offline(pack.join("missing"), "absent")
        .await
        .is_err());
    manager.catalog_error = Some("invalid".into());
    assert!(manager.inspect_offline(pack, "bad-catalog").await.is_err());
}

#[tokio::test]
async fn offline_inspection_cancellation_releases_the_operation_and_discards_partial_results() {
    let temp = TempDir::new().unwrap();
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = std::sync::Mutex::new(Some(tx));
    let (release, wait) = std::sync::mpsc::channel();
    let wait = std::sync::Mutex::new(wait);
    let manager = Arc::new(runtime::RuntimeManager::new(
        temp.path().join("app"),
        Arc::new(move |e| {
            if let Some(tx) = tx.lock().unwrap().take() {
                tx.send(e.operation_id).unwrap();
                wait.lock()
                    .unwrap()
                    .recv_timeout(std::time::Duration::from_secs(10))
                    .unwrap();
            }
        }),
    ));
    let scan = tokio::spawn({
        let manager = manager.clone();
        let directory = temp.path().to_owned();
        async move { manager.inspect_offline(directory, "scan").await }
    });
    assert_eq!(rx.await.unwrap(), "scan");
    manager.cancel("scan").await;
    release.send(()).unwrap();
    assert!(scan
        .await
        .unwrap()
        .unwrap_err()
        .to_string()
        .contains("cancelled"));
    assert!(manager
        .inspect_offline(temp.path().to_owned(), "scan")
        .await
        .is_ok());
}

#[tokio::test]
#[ignore = "requires a complete offline pack for this build and platform"]
async fn verify_local_offline_pack_against_embedded_catalog() {
    let pack = std::env::var_os("STACKCABIN_OFFLINE_DIR").expect("Set STACKCABIN_OFFLINE_DIR");
    let temp = TempDir::new().unwrap();
    let manager = runtime::RuntimeManager::new(temp.path().join("app"), Arc::new(|_| {}));
    let checks = manager
        .inspect_offline(pack.into(), "verify")
        .await
        .unwrap();
    assert_eq!(checks.len(), manager.list().len());
    for (id, status) in checks {
        assert_eq!(status, OfflineStatus::Verified, "{id}");
    }
}
#[tokio::test]
async fn occupied_port_is_not_taken_from_another_process() {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let occupied = listener.local_addr().unwrap().port();
    let selected = stackcabin_core::process::available_port(occupied)
        .await
        .unwrap();
    assert_ne!(selected, occupied);
    assert!(tokio::net::TcpStream::connect(("127.0.0.1", occupied))
        .await
        .is_ok());
}

#[tokio::test]
async fn restore_preserves_a_destination_created_during_verification() {
    let temp = TempDir::new().unwrap();
    let original = core(&temp);
    let project = original
        .create(temp.path(), "source", Preset::Static, true)
        .unwrap();
    let backup = original.backup(&project.id, "test").await.unwrap();
    let destination = temp.path().join("concurrent-user-folder");
    let concurrent = destination.clone();
    let restoring = AppCore::new(
        temp.path().join("restoring-app"),
        Arc::new(move |event| {
            if event.subject == "restore" && event.message == "Project files verified" {
                std::fs::create_dir(&concurrent).unwrap();
                std::fs::write(concurrent.join("user-work.txt"), "keep this").unwrap();
            }
        }),
    )
    .unwrap();
    assert!(restoring
        .restore(std::path::Path::new(&backup.path), &destination, true)
        .await
        .is_err());
    assert_eq!(
        std::fs::read_to_string(destination.join("user-work.txt")).unwrap(),
        "keep this"
    );
}

// This ignored fixture is only launched as an owned child by the lifecycle test.
#[test]
#[ignore]
fn http_worker() {
    #[cfg(unix)]
    if std::env::var_os("STACKCABIN_TEST_IGNORE_TERM").is_some() {
        unsafe {
            libc::signal(libc::SIGTERM, libc::SIG_IGN);
        }
    }
    let port: u16 = std::env::var("STACKCABIN_TEST_PORT")
        .unwrap()
        .parse()
        .unwrap();
    let listener = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
    for connection in listener.incoming() {
        let mut stream = connection.unwrap();
        let mut request = [0u8; 1024];
        let _ = stream.read(&mut request);
        let response = if let Ok(location) = std::env::var("STACKCABIN_TEST_REDIRECT_TO") {
            format!("HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
        } else {
            "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK".into()
        };
        let _ = stream.write_all(response.as_bytes());
    }
}

#[tokio::test]
async fn loopback_health_ignores_machine_proxy_and_does_not_follow_redirects() {
    // Isolate the proxy environment in another test process; no global env
    // mutation can interfere with tests running concurrently in this process.
    if std::env::var_os("STACKCABIN_PROXY_PROBE_CHILD").is_none() {
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "loopback_health_ignores_machine_proxy_and_does_not_follow_redirects",
                "--nocapture",
            ])
            .env("STACKCABIN_PROXY_PROBE_CHILD", "1")
            .env("HTTP_PROXY", "http://127.0.0.1:1")
            .env("http_proxy", "http://127.0.0.1:1")
            .env("NO_PROXY", "")
            .env("no_proxy", "")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }
    let temp = TempDir::new().unwrap();
    let port = stackcabin_core::process::available_port(0).await.unwrap();
    let mut process = stackcabin_core::process::OwnedProcess::spawn(
        &std::env::current_exe().unwrap(),
        &[
            "--ignored".into(),
            "--exact".into(),
            "http_worker".into(),
            "--nocapture".into(),
        ],
        temp.path(),
        &BTreeMap::from([
            ("STACKCABIN_TEST_PORT".into(), port.to_string()),
            (
                "STACKCABIN_TEST_REDIRECT_TO".into(),
                "http://127.0.0.1:1/unreachable-login".into(),
            ),
        ]),
        "redirect-worker",
        "test",
        Arc::new(|_| {}),
    )
    .await
    .unwrap();
    let result =
        tokio::time::timeout(std::time::Duration::from_secs(5), process.ready(port, true)).await;
    process.stop().await;
    result
        .expect("Loopback readiness used a proxy or followed the project's redirect")
        .unwrap();
}
#[tokio::test]
async fn owned_native_process_health_and_shutdown_are_real() {
    let temp = TempDir::new().unwrap();
    let port = stackcabin_core::process::available_port(0).await.unwrap();
    let mut process = stackcabin_core::process::OwnedProcess::spawn(
        &std::env::current_exe().unwrap(),
        &[
            "--ignored".into(),
            "--exact".into(),
            "http_parent".into(),
            "--nocapture".into(),
        ],
        temp.path(),
        &BTreeMap::from([
            ("STACKCABIN_TEST_PORT".into(), port.to_string()),
            ("STACKCABIN_TEST_IGNORE_TERM".into(), "1".into()),
        ]),
        "worker",
        "test",
        Arc::new(|_| {}),
    )
    .await
    .unwrap();
    process.ready(port, true).await.unwrap();
    assert_eq!(process.info.state, ProcessState::Running);
    let body = reqwest::get(format!("http://127.0.0.1:{port}"))
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert_eq!(body, "OK");
    process.stop().await;
    assert_eq!(process.info.state, ProcessState::Stopped);
    assert!(tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .is_err());
}

// This fixture deliberately outlives its launcher; the supervisor must own its grandchild.
#[test]
#[ignore]
#[allow(clippy::zombie_processes)]
fn http_parent() {
    let _worker = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--ignored", "--exact", "http_worker", "--nocapture"])
        .spawn()
        .unwrap();
    loop {
        if std::env::var_os("STACKCABIN_PARENT_EXIT_FILE")
            .is_some_and(|path| std::path::Path::new(&path).exists())
        {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

#[tokio::test]
async fn unexpected_parent_exit_reaps_owned_grandchildren() {
    let temp = TempDir::new().unwrap();
    let port = stackcabin_core::process::available_port(0).await.unwrap();
    let exit_file = temp.path().join("exit-parent");
    let mut process = stackcabin_core::process::OwnedProcess::spawn(
        &std::env::current_exe().unwrap(),
        &[
            "--ignored".into(),
            "--exact".into(),
            "http_parent".into(),
            "--nocapture".into(),
        ],
        temp.path(),
        &BTreeMap::from([
            ("STACKCABIN_TEST_PORT".into(), port.to_string()),
            (
                "STACKCABIN_PARENT_EXIT_FILE".into(),
                exit_file.to_string_lossy().into(),
            ),
        ]),
        "parent",
        "test",
        Arc::new(|_| {}),
    )
    .await
    .unwrap();
    process.ready(port, true).await.unwrap();
    std::fs::write(exit_file, "exit").unwrap();
    for _ in 0..100 {
        process.poll();
        if process.info.state == ProcessState::Failed
            && tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .is_err()
        {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    panic!("Parent failure left an owned grandchild listening on {port}");
}
