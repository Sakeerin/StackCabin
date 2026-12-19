use stackcabin_core::{models::*, project, AppCore};
use std::{path::Path, sync::Arc};
use tempfile::TempDir;

fn core(temp: &TempDir) -> AppCore {
    AppCore::new(temp.path().join("app-data"), Arc::new(|_| {})).unwrap()
}

#[tokio::test]
async fn stopped_projects_protect_only_their_selected_versions_and_shared_tools() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let shop = core
        .create(temp.path(), "ร้านค้า", Preset::Node, false)
        .unwrap();
    let blog = core
        .create(temp.path(), "blog", Preset::Static, false)
        .unwrap();
    let state = core.snapshot().await.unwrap();
    let find = |component: &str, prefix: &str| {
        state
            .runtimes
            .iter()
            .find(|r| r.artifact.component == component && r.artifact.version.starts_with(prefix))
            .unwrap()
    };
    let pinned = find("node", "24.");
    let unused = find("node", "22.");
    let caddy = find("caddy", "");
    assert_eq!(pinned.required_by, std::slice::from_ref(&shop.id));
    assert!(unused.required_by.is_empty());
    assert_eq!(caddy.required_by, [blog.id.clone(), shop.id.clone()]);
    for item in [pinned, unused, caddy] {
        let path = core.store.root.join("runtimes").join(&item.artifact.id);
        std::fs::create_dir_all(&path).unwrap();
        let marker = path.join("fixture");
        std::fs::write(&marker, b"test").unwrap();
        let result = core.runtimes.remove(&item.artifact.id, &state.projects);
        if item.required_by.is_empty() {
            result.unwrap();
            assert!(!path.exists());
        } else {
            assert!(result.unwrap_err().to_string().contains("referenced"));
            assert!(marker.exists());
        }
    }
    core.store.forget(&shop.id).unwrap();
    let remaining = core.snapshot().await.unwrap();
    core.runtimes
        .remove(&pinned.artifact.id, &remaining.projects)
        .unwrap();
    assert!(core
        .runtimes
        .remove(&caddy.artifact.id, &remaining.projects)
        .is_err());
    assert!(Path::new(&shop.path).join("server.mjs").exists());
}

#[tokio::test]
async fn runtime_references_follow_lockfiles_processes_and_database_bindings() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path().join("direct entry");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("package.json"), r#"{"main":"app.js"}"#).unwrap();
    std::fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
    let mut project = core
        .import(&root, project::detect(&root).unwrap(), false)
        .unwrap();
    for manager in ["pnpm", "yarn"] {
        if manager == "yarn" {
            project.spec.processes[0].tool = "yarn".into();
            core.store.save_project(&project).unwrap();
        }
        let state = core.snapshot().await.unwrap();
        for tool in ["pnpm", "yarn"] {
            let runtime = state
                .runtimes
                .iter()
                .find(|r| r.artifact.component == tool)
                .unwrap();
            assert_eq!(runtime.required_by.contains(&project.id), tool == manager);
            if tool == manager {
                assert!(core
                    .runtimes
                    .remove(&runtime.artifact.id, &state.projects)
                    .is_err());
            }
        }
    }
    // Model bindings without provisioning real database services on the test host.
    let mut manager =
        stackcabin_core::runtime::RuntimeManager::new(core.store.root.clone(), Arc::new(|_| {}));
    let template = manager.list()[0].artifact.clone();
    manager.catalog.artifacts = ["mariadb", "postgres", "composer", "cacert"]
        .into_iter()
        .map(|id| RuntimeArtifact {
            component: id.into(),
            id: id.into(),
            ..template.clone()
        })
        .collect();
    project.spec = project::default_spec("app", Preset::Php);
    for engine in [
        DatabaseEngine::Mariadb,
        DatabaseEngine::Postgres,
        DatabaseEngine::Sqlite,
    ] {
        let bound = stackcabin_core::database::engine_id(&engine);
        project.spec.database = Some(DatabaseBinding {
            engine,
            name: "data".into(),
            username: "owner".into(),
            port: 0,
        });
        for id in ["mariadb", "postgres", "composer", "cacert"] {
            let protected = id == bound || matches!(id, "composer" | "cacert");
            let result = manager.remove(id, std::slice::from_ref(&project));
            assert_eq!(result.is_err(), protected, "{bound} / {id}: {result:?}");
        }
    }
}

#[test]
fn new_laravel_persists_the_reviewed_runtime_versions_without_running_setup() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let mut template = project::default_spec("preview", Preset::Laravel);
    template.runtimes[0].version = "8.4".into();
    template.runtimes[1].version = "22".into();
    let review = core
        .project_plan(None, Preset::Laravel, Some(template.clone()))
        .unwrap();
    let created = core
        .create_with_runtimes(
            temp.path(),
            "ร้าน ใหม่",
            Preset::Laravel,
            false,
            Some(template.runtimes),
        )
        .unwrap();
    let path = Path::new(&created.path);
    assert!(!created.trusted);
    assert_eq!(created.spec.name, "ร้าน ใหม่");
    assert!(path.join(".stackcabin-laravel-pending").is_file());
    assert!(!path.join("vendor").exists());
    let lock: serde_json::Value =
        serde_json::from_slice(&std::fs::read(path.join("stackcabin.lock.json")).unwrap()).unwrap();
    let pins = serde_json::to_value(&created.spec.runtimes).unwrap();
    assert_eq!(lock["runtimes"], pins);
    assert_eq!(
        serde_json::to_value(project::detect(path).unwrap().runtimes).unwrap(),
        pins
    );
    for (runtime, expected) in created.spec.runtimes.iter().zip(["8.4", "22"]) {
        let requirement = review
            .requirements
            .iter()
            .find(|r| r.component == runtime.component)
            .unwrap();
        assert_eq!(runtime.version, requirement.version);
        assert!(
            runtime.version == expected || runtime.version.starts_with(&format!("{expected}."))
        );
    }
}

#[test]
fn invalid_starter_selections_leave_the_destination_available_for_retry() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let selection = |component: &str, version: &str| RuntimeSelection {
        component: component.into(),
        version: version.into(),
    };
    for (preset, runtimes) in [
        (Preset::Node, vec![]),
        (
            Preset::Laravel,
            vec![selection("php", "8.5"), selection("php", "8.4")],
        ),
        (Preset::Static, vec![selection("node", "22")]),
        (Preset::React, vec![selection("php", "8.4")]),
        (Preset::Node, vec![selection("node", "latest")]),
    ] {
        assert!(core
            .create_with_runtimes(temp.path(), "retry", preset, false, Some(runtimes))
            .is_err());
        assert!(!temp.path().join("retry").exists());
        assert!(core.store.projects().unwrap().is_empty());
    }
    let created = core
        .create(temp.path(), "retry", Preset::Node, false)
        .unwrap();
    assert_eq!(created.spec.runtimes.len(), 1);
    let node = &created.spec.runtimes[0];
    assert_eq!(node.component, "node");
    assert!(node.version == "24" || node.version.starts_with("24."));
}

#[test]
fn every_starter_can_be_previewed_without_creating_or_trusting_a_project() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    for preset in [
        Preset::Static,
        Preset::Php,
        Preset::Laravel,
        Preset::Node,
        Preset::Express,
        Preset::Vue,
        Preset::React,
        Preset::Nest,
        Preset::Next,
    ] {
        let plan = core.project_plan(None, preset, None).unwrap();
        assert_eq!(
            plan.requirements
                .iter()
                .filter(|r| r.component == "caddy")
                .count(),
            1
        );
        assert!(plan.requirements.iter().all(|r| !r.installed));
        assert!(!plan.processes.is_empty());
    }
    assert!(core.store.projects().unwrap().is_empty());
    for folder in ["runtimes", "downloads", "staging", "backups", "services"] {
        assert_eq!(
            std::fs::read_dir(core.store.root.join(folder))
                .unwrap()
                .count(),
            0
        );
    }
}

#[test]
fn dependency_manifests_enforce_the_existing_size_limit_at_import() {
    const LIMIT: usize = 4 * 1024 * 1024;
    let temp = TempDir::new().unwrap();
    for (name, preset) in [
        ("package.json", Preset::Node),
        ("composer.json", Preset::Php),
    ] {
        let path = temp.path().join(name);
        let mut contents = b"{}".to_vec();
        contents.resize(LIMIT - 1, b' ');
        std::fs::write(&path, &contents).unwrap();
        assert_eq!(project::detect(temp.path()).unwrap().preset, preset);
        contents.push(b' ');
        std::fs::write(&path, &contents).unwrap();
        let error = project::detect(temp.path()).unwrap_err().to_string();
        assert!(
            error.contains("smaller than 4 MiB") && error.contains(name),
            "{error}"
        );
        std::fs::remove_file(path).unwrap();
    }
}

#[test]
fn portable_manifest_keeps_precedence_and_read_errors_name_the_file() {
    let temp = TempDir::new().unwrap();
    let manifest = temp.path().join("stackcabin.json");
    std::fs::create_dir(&manifest).unwrap();
    let error = project::detect(temp.path()).unwrap_err().to_string();
    assert!(error.contains("stackcabin.json"), "{error}");
    std::fs::remove_dir(&manifest).unwrap();
    std::fs::write(temp.path().join("package.json"), "{").unwrap();
    let mut contents = serde_json::to_vec(&project::default_spec("portable", Preset::Php)).unwrap();
    contents.resize(4 * 1024 * 1024, b' ');
    std::fs::write(&manifest, contents).unwrap();
    assert_eq!(project::detect(temp.path()).unwrap().name, "portable");
}

#[cfg(unix)]
#[test]
fn detection_rejects_a_manifest_pipe_without_waiting_for_a_writer() {
    let temp = TempDir::new().unwrap();
    let pipe = temp.path().join("package.json");
    assert!(std::process::Command::new("mkfifo")
        .arg(&pipe)
        .status()
        .unwrap()
        .success());
    let (send, receive) = std::sync::mpsc::channel();
    let folder = temp.path().to_path_buf();
    std::thread::spawn(move || {
        let result = project::detect(&folder);
        let _ = send.send(result);
    });
    let error = receive
        .recv_timeout(std::time::Duration::from_secs(5))
        .expect("import waited on a named pipe")
        .unwrap_err();
    assert!(error.to_string().contains("package.json"));
}

#[test]
fn import_preview_reads_lockfiles_without_executing_package_scripts_or_changing_source() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path().join("นำเข้า ทดสอบ");
    std::fs::create_dir(&root).unwrap();
    let package = br#"{"scripts":{"dev":"node server.js","postinstall":"node -e \"require('fs').writeFileSync('EXECUTED','bad')\""}}"#;
    std::fs::write(root.join("package.json"), package).unwrap();
    std::fs::write(root.join("package-lock.json"), "{}").unwrap();
    let spec = project::detect(&root).unwrap();
    let plan = core
        .project_plan(Some(&root), spec.preset.clone(), Some(spec))
        .unwrap();
    assert_eq!(plan.commands.len(), 1);
    assert_eq!(plan.commands[0].tool, "npm");
    assert_eq!(plan.commands[0].args, ["ci"]);
    assert!(!root.join("EXECUTED").exists());
    assert!(!root.join("stackcabin.json").exists());
    assert_eq!(std::fs::read(root.join("package.json")).unwrap(), package);
    assert!(core.store.projects().unwrap().is_empty());
}

#[test]
fn imported_shrinkwrap_selects_ci_only_for_npm() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path().join("import shrinkwrap");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("package.json"), r#"{"main":"index.js"}"#).unwrap();
    let command = || {
        let spec = project::detect(&root).unwrap();
        core.project_plan(Some(&root), spec.preset.clone(), Some(spec))
            .unwrap()
            .commands
            .remove(0)
    };
    assert_eq!(command().args, ["install"]);
    std::fs::write(root.join("npm-shrinkwrap.json"), "{}").unwrap();
    let npm = command();
    assert_eq!(npm.tool, "npm");
    assert_eq!(npm.args, ["ci"]);
    for (manager, lock) in [("pnpm", "pnpm-lock.yaml"), ("yarn", "yarn.lock")] {
        std::fs::write(root.join(lock), "").unwrap();
        let selected = command();
        assert_eq!(selected.tool, manager);
        assert_eq!(selected.args, ["install"]);
        std::fs::remove_file(root.join(lock)).unwrap();
    }
}

#[test]
fn preview_retains_detected_pnpm_and_yarn_without_duplicate_tools() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    for (manager, lock) in [("pnpm", "pnpm-lock.yaml"), ("yarn", "yarn.lock")] {
        let root = temp.path().join(manager);
        std::fs::create_dir(&root).unwrap();
        std::fs::write(
            root.join("package.json"),
            r#"{"scripts":{"dev":"vite"},"devDependencies":{"vite":"^6"}}"#,
        )
        .unwrap();
        std::fs::write(root.join(lock), "").unwrap();
        let spec = project::detect(&root).unwrap();
        let plan = core
            .project_plan(Some(&root), spec.preset.clone(), Some(spec))
            .unwrap();
        assert_eq!(plan.commands[0].tool, manager);
        assert_eq!(plan.commands[0].args, ["install"]);
        assert_eq!(
            plan.requirements
                .iter()
                .filter(|r| r.component == manager)
                .count(),
            1
        );
    }
}

#[test]
fn imported_dev_servers_forward_the_loopback_host_and_port_with_each_manager() {
    let temp = TempDir::new().unwrap();
    for (manager, lock) in [
        ("npm", "package-lock.json"),
        ("pnpm", "pnpm-lock.yaml"),
        ("yarn", "yarn.lock"),
    ] {
        for (dependency, host_flag) in [
            ("react", "--host"),
            ("vue", "--host"),
            ("next", "--hostname"),
            ("laravel", "--host"),
        ] {
            let root = temp.path().join(format!("{manager}-{dependency}"));
            std::fs::create_dir(&root).unwrap();
            if dependency == "laravel" {
                std::fs::write(root.join("artisan"), "").unwrap();
            }
            std::fs::write(root.join(lock), "").unwrap();
            let package = serde_json::json!({
                "scripts": { "dev": "dev-server" }, "dependencies": { (dependency): "1" }
            });
            std::fs::write(root.join("package.json"), package.to_string()).unwrap();
            let spec = project::detect(&root).unwrap();
            let process = spec.processes.iter().find(|p| p.tool == manager).unwrap();
            let mut expected = vec!["run", "dev"];
            if manager == "npm" {
                expected.push("--");
            }
            expected.extend([host_flag, "127.0.0.1", "--port", "${PORT}"]);
            if dependency != "next" {
                expected.push("--strictPort");
            }
            assert_eq!(process.args, expected, "{manager} / {dependency}");
        }
    }
}

#[test]
fn direct_node_entry_and_build_only_laravel_use_their_folders_package_manager() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    for (manager, lock, laravel, entry) in [
        ("pnpm", "pnpm-lock.yaml", false, "node"),
        ("yarn", "yarn.lock", false, "node"),
        ("pnpm", "pnpm-lock.yaml", true, "php-web"),
    ] {
        let root = temp.path().join(format!("{manager}-{entry}"));
        std::fs::create_dir(&root).unwrap();
        if laravel {
            std::fs::write(root.join("artisan"), "").unwrap();
        }
        std::fs::write(root.join(lock), "").unwrap();
        std::fs::write(
            root.join("package.json"),
            r#"{"main":"index.cjs","scripts":{"build":"vite build"}}"#,
        )
        .unwrap();
        let spec = project::detect(&root).unwrap();
        let plan = core
            .project_plan(Some(&root), spec.preset.clone(), Some(spec))
            .unwrap();
        assert_eq!(plan.processes.len(), 1);
        assert_eq!(plan.processes[0].tool, entry);
        assert_eq!(plan.commands.len(), 1);
        assert_eq!(plan.commands[0].tool, manager);
        assert_eq!(plan.commands[0].args, ["install"]);
        assert!(plan.requirements.iter().any(|r| r.component == manager));
        assert!(plan.requirements.iter().any(|r| r.component == "node"));
    }
}

#[test]
fn import_detects_language_version_files_and_preserves_the_reviewed_selection() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path().join("ร้านค้า runtime");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("artisan"), "").unwrap();
    std::fs::write(root.join("package.json"), r#"{"scripts":{"dev":"vite"}}"#).unwrap();
    std::fs::write(root.join(".node-version"), "24").unwrap();
    std::fs::write(
        root.join(".nvmrc"),
        "\u{feff}# project version\r\nv22 # LTS\r\n",
    )
    .unwrap();
    std::fs::write(root.join(".php-version"), "8.4\n").unwrap();
    let spec = project::detect(&root).unwrap();
    let pins = |spec: &ProjectSpec| {
        spec.runtimes
            .iter()
            .map(|r| (r.component.clone(), r.version.clone()))
            .collect::<std::collections::BTreeMap<_, _>>()
    };
    assert_eq!(pins(&spec)["node"], "22");
    assert_eq!(pins(&spec)["php"], "8.4");
    let plan = core
        .project_plan(Some(&root), Preset::Laravel, Some(spec.clone()))
        .unwrap();
    assert!(!root.join("stackcabin.json").exists());
    let saved = core.import(&root, spec, false).unwrap();
    for runtime in &saved.spec.runtimes {
        let reviewed = plan
            .requirements
            .iter()
            .find(|r| r.component == runtime.component)
            .unwrap();
        assert_eq!(runtime.version, reviewed.version);
    }
    std::fs::write(root.join(".nvmrc"), "24").unwrap();
    std::fs::write(root.join(".php-version"), "8.5").unwrap();
    assert_eq!(pins(&project::detect(&root).unwrap()), pins(&saved.spec));
}

#[test]
fn unsupported_hints_fall_back_and_an_unavailable_numeric_pin_stays_visible() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    std::fs::write(root.join(".php-version"), "8.4").unwrap();
    std::fs::write(root.join(".node-version"), "22.99.99\n").unwrap();
    for hint in [
        "lts/*",
        "^22",
        "22\n24",
        "22..1",
        "22.1.0.1",
        "# empty",
        &" ".repeat(4097),
    ] {
        std::fs::write(root.join(".nvmrc"), hint).unwrap();
        let spec = project::detect(root).unwrap();
        assert_eq!(spec.runtimes.len(), 1);
        assert_eq!(spec.runtimes[0].version, "22.99.99");
    }
    let spec = project::detect(root).unwrap();
    let plan = core
        .project_plan(Some(root), spec.preset.clone(), Some(spec))
        .unwrap();
    let node = plan
        .requirements
        .iter()
        .find(|r| r.component == "node")
        .unwrap();
    assert_eq!(node.version, "22.99.99");
    assert!(node.artifact_id.is_none());
    std::fs::remove_file(root.join(".node-version")).unwrap();
    assert_eq!(project::detect(root).unwrap().runtimes[0].version, "24");
}

#[test]
fn importing_keeps_the_runtime_versions_reviewed_for_each_language() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let root = temp.path().join("ร้านค้า ตัวอย่าง");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("artisan"), "").unwrap();
    std::fs::write(root.join("package.json"), r#"{"scripts":{"dev":"vite"}}"#).unwrap();
    let mut spec = project::detect(&root).unwrap();
    for runtime in &mut spec.runtimes {
        runtime.version = match runtime.component.as_str() {
            "php" => "8.4",
            "node" => "22",
            other => panic!("Unexpected runtime {other}"),
        }
        .into();
    }
    let plan = core
        .project_plan(Some(&root), Preset::Laravel, Some(spec.clone()))
        .unwrap();
    let saved = core.import(&root, spec, false).unwrap();
    assert!(!saved.trusted);
    let manifest = project::detect(&root).unwrap();
    let lock: serde_json::Value =
        serde_json::from_slice(&std::fs::read(root.join("stackcabin.lock.json")).unwrap()).unwrap();
    let pins = serde_json::to_value(&saved.spec.runtimes).unwrap();
    assert_eq!(serde_json::to_value(manifest.runtimes).unwrap(), pins);
    assert_eq!(lock["runtimes"], pins);
    for (component, branch) in [("php", "8.4"), ("node", "22")] {
        let reviewed = plan
            .requirements
            .iter()
            .find(|r| r.component == component)
            .unwrap();
        let saved = saved
            .spec
            .runtimes
            .iter()
            .find(|r| r.component == component)
            .unwrap();
        assert!(saved.version == branch || saved.version.starts_with(&format!("{branch}.")));
        assert_eq!(reviewed.version, saved.version);
    }
}

#[test]
fn preview_reports_an_unavailable_pin_without_selecting_a_different_version() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let mut spec = project::default_spec("missing", Preset::Node);
    spec.runtimes[0].version = "999.0.0".into();
    let plan = core.project_plan(None, Preset::Node, Some(spec)).unwrap();
    let node = plan
        .requirements
        .iter()
        .find(|r| r.component == "node")
        .unwrap();
    assert_eq!(node.version, "999.0.0");
    assert!(node.artifact_id.is_none());
    assert!(!node.installed);
    assert_eq!(node.download_bytes, 0);
    assert!(core
        .project_plan(Some(Path::new("missing-folder")), Preset::Node, None)
        .is_err());
}

#[test]
fn laravel_preview_explains_generated_lockfile_choices_and_keeps_both_processes() {
    let temp = TempDir::new().unwrap();
    let core = core(&temp);
    let plan = core.project_plan(None, Preset::Laravel, None).unwrap();
    assert_eq!(plan.commands.len(), 3);
    assert_eq!(plan.commands[0].tool, "composer");
    assert_eq!(plan.commands[0].args[2], "${LARAVEL_DESTINATION}");
    assert_eq!(plan.commands[1].args, ["ci"]);
    assert_eq!(
        plan.commands[1].condition.as_deref(),
        Some("generated-lockfile")
    );
    assert_eq!(plan.commands[2].args, ["install"]);
    assert_eq!(
        plan.commands[2].condition.as_deref(),
        Some("generated-no-lockfile")
    );
    assert_eq!(plan.processes.len(), 2);
}
