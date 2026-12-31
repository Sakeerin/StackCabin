//! Real-runtime acceptance test. Keeps a disposable workspace for inspection.
//! STACKCABIN_SMOKE_DIR must point inside your intended test workspace.
use anyhow::{Context, Result};
use stackcabin_core::{
    models::*,
    runtime::{ARCH, PLATFORM},
    AppCore,
};
use std::{path::PathBuf, sync::Arc, time::Duration};

#[path = "support/persistence.rs"]
mod persistence;

// Re-check every project after the other runtimes and databases have started.
// A successful first request alone cannot detect shared FPM configuration or
// environment changes that accidentally redirect a previously running project.
async fn assert_project_response(url: &str, host: &str, runtime: Option<&str>) -> Result<()> {
    let response = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()?
        .get(url)
        .header("Host", host)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .with_context(|| format!("GET {url}, Host={host}, selected runtime={runtime:?}"))?
        .error_for_status()?;
    if let Some(runtime) = runtime {
        anyhow::ensure!(
            response
                .headers()
                .get("X-StackCabin-Runtime")
                .and_then(|v| v.to_str().ok())
                == Some(runtime),
            "Server at {url} used a different runtime than {runtime}"
        );
    }
    anyhow::ensure!(
        response.text().await?.contains("ready to build"),
        "Server at {url} returned a different project"
    );
    Ok(())
}

// Capture live evidence before dropping the owned processes. Diagnostic probes
// never replace the failed assertion, even when a later request succeeds.
async fn diagnose_http_failure(core: &AppCore, routed: &str, host: &str, fallback: &str) {
    eprintln!("HTTP FAILURE: routed={routed}, Host={host}, fallback={fallback}");
    match tokio::time::timeout(Duration::from_secs(3), core.supervisor.statuses()).await {
        Ok(statuses) => eprintln!("Owned project process states: {statuses:?}"),
        Err(_) => eprintln!("Process status collection timed out"),
    }
    for event in core
        .logs(Some("service:caddy"))
        .into_iter()
        .rev()
        .take(40)
        .rev()
    {
        eprintln!("Caddy: {}", event.message);
    }
    let mut probes = vec![
        (routed.to_string(), host.to_string()),
        (fallback.to_string(), "127.0.0.1".into()),
    ];
    if let Ok(config) = std::fs::read(core.store.root.join("services/caddy.json")) {
        if let Ok(config) = serde_json::from_slice::<serde_json::Value>(&config) {
            if let Some(admin) = config["admin"]["listen"].as_str() {
                probes.push((format!("http://{admin}/"), "127.0.0.1".into()));
            }
        }
    }
    for (url, host) in probes {
        let probe = async {
            use tokio::io::{AsyncReadExt, AsyncWriteExt};
            let parsed = reqwest::Url::parse(&url)?;
            anyhow::ensure!(
                parsed.host_str() == Some("127.0.0.1"),
                "Probe must use loopback"
            );
            let mut stream = tokio::net::TcpStream::connect((
                "127.0.0.1",
                parsed.port_or_known_default().context("No probe port")?,
            ))
            .await?;
            stream
                .write_all(
                    format!("GET / HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
                        .as_bytes(),
                )
                .await?;
            let mut bytes = [0; 128];
            let length = stream.read(&mut bytes).await?;
            let response = String::from_utf8_lossy(&bytes[..length]);
            let status = if response.starts_with("HTTP/") {
                response
                    .split_whitespace()
                    .take(2)
                    .collect::<Vec<_>>()
                    .join(" ")
            } else {
                format!("non-HTTP response ({length} bytes)")
            };
            Ok::<_, anyhow::Error>(status)
        };
        eprintln!(
            "Raw HTTP probe {url}, Host={host}: {:?}",
            tokio::time::timeout(Duration::from_secs(3), probe).await
        );
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    match std::env::args().nth(1).as_deref() {
        None => {}
        Some("record-persistence") => return persistence::run("record").await,
        Some("verify-persistence") => return persistence::run("verify").await,
        Some(_) => anyhow::bail!("Use no argument, record-persistence or verify-persistence"),
    }
    let root = PathBuf::from(
        std::env::var("STACKCABIN_SMOKE_DIR")
            .context("Set STACKCABIN_SMOKE_DIR to an explicit disposable test workspace")?,
    );
    std::fs::create_dir_all(&root)?;
    let root = root.canonicalize()?;
    let core = AppCore::new(
        root.join("app-data"),
        Arc::new(|event| {
            let postgres_log = event.kind == "log"
                && event.subject == "service:postgres"
                && !["password", "statement:", "query:", "detail:", "context:"]
                    .iter()
                    .any(|word| event.message.to_ascii_lowercase().contains(word));
            let install_phase =
                event.kind == "progress" && matches!(event.progress, Some(0.0 | 90.0));
            if ["error", "complete"].contains(&event.kind.as_str()) || postgres_log || install_phase
            {
                println!("{}: {}", event.subject, event.message)
            }
        }),
    )?;
    anyhow::ensure!(
        core.runtimes.catalog_error.is_none(),
        "Catalog: {:?}",
        core.runtimes.catalog_error
    );
    let components = std::env::var("STACKCABIN_SMOKE_COMPONENTS")
        .unwrap_or_else(|_| "node,caddy,php,cacert,composer".into());
    let requirements: Vec<_> = core
        .runtimes
        .catalog
        .artifacts
        .iter()
        .filter(|a| {
            a.platform == PLATFORM
                && a.arch == ARCH
                && components.split(',').any(|c| c == a.component)
        })
        .cloned()
        .collect();
    let export_source = std::env::var_os("STACKCABIN_EXPORT_SOURCE");
    let offline = if let Some(source) = &export_source {
        anyhow::ensure!(
            std::env::var_os("STACKCABIN_OFFLINE_DIR").is_none()
                && std::env::var_os("STACKCABIN_PUBLISHER_CACHE").is_none()
                && !requirements.is_empty()
                && core.runtimes.list().iter().all(|r| !r.installed)
                && root.join("app-data/downloads").read_dir()?.next().is_none(),
            "Export acceptance requires an empty destination with no other archive source"
        );
        let original =
            stackcabin_core::runtime::RuntimeManager::new(source.into(), Arc::new(|_| {}));
        let export = original.export_offline(root.clone(), "export").await?;
        for artifact in &requirements {
            anyhow::ensure!(
                export.checks.get(&artifact.id) == Some(&OfflineStatus::Verified),
                "Missing verified export for {}",
                artifact.id
            );
        }
        println!(
            "PASS exported {} verified archives into a fresh workspace",
            requirements.len()
        );
        Some(PathBuf::from(
            export.folder.context("Empty offline export")?,
        ))
    } else {
        std::env::var_os("STACKCABIN_OFFLINE_DIR").map(PathBuf::from)
    };
    if let Some(folder) = &offline {
        let checks = core
            .runtimes
            .inspect_offline(folder.clone(), "offline-check")
            .await?;
        for artifact in &requirements {
            anyhow::ensure!(
                checks.get(&artifact.id) == Some(&OfflineStatus::Verified),
                "Offline verification failed for {}: {:?}",
                artifact.id,
                checks.get(&artifact.id)
            );
        }
        println!(
            "Verified {} selected offline runtime files",
            requirements.len()
        );
        if export_source.is_some() {
            let ids = requirements.iter().map(|a| a.id.clone()).collect();
            core.runtimes
                .install_offline_batch(folder.clone(), ids, "batch")
                .await?;
            anyhow::ensure!(
                requirements.iter().all(|a| core.runtimes.is_installed(a)),
                "Batch did not install every selected runtime"
            );
            println!(
                "PASS installed {} verified runtimes in one offline batch",
                requirements.len()
            );
        }
    }
    for artifact in requirements {
        if export_source.is_none() {
            println!("Installing {}", artifact.id);
            if let Ok(cache) = std::env::var("STACKCABIN_PUBLISHER_CACHE") {
                use sha2::{Digest, Sha256};
                let key = hex::encode(Sha256::digest(artifact.url.as_bytes()));
                let source = PathBuf::from(cache).join(key);
                let destination = root.join("app-data/downloads").join(&artifact.sha256);
                if source.is_file() && !destination.exists() {
                    std::fs::copy(source, destination)?;
                }
            }
            core.runtimes
                .install(&artifact.id, &artifact.id, offline.clone())
                .await?;
        }
        if ["php", "node", "mariadb", "postgres"].contains(&artifact.component.as_str()) {
            let tool = match artifact.component.as_str() {
                "mariadb" => "mariadbd",
                other => other,
            };
            let executable = core
                .runtimes
                .resolve(&artifact.component, &artifact.version, tool)?;
            let output = tokio::process::Command::new(executable)
                .arg("--version")
                .output()
                .await?;
            anyhow::ensure!(
                output.status.success()
                    && String::from_utf8_lossy(&output.stdout).contains(&artifact.version),
                "Managed executable version does not match its catalog selection"
            );
        }
    }
    let projects_dir = root.join("projects");
    std::fs::create_dir_all(&projects_dir)?;
    let mut ids = vec![];
    let mut observations = vec![];
    let branches = std::env::var("STACKCABIN_SMOKE_BRANCHES").ok();
    for (preset, branch) in [
        (Preset::Static, None),
        (Preset::Node, Some("22.")),
        (Preset::Node, Some("24.")),
        (Preset::Php, Some("8.4.")),
        (Preset::Php, Some("8.5.")),
    ] {
        if branch.is_some_and(|branch| {
            branches
                .as_ref()
                .is_some_and(|selected| !selected.split(',').any(|item| item == branch))
        }) {
            continue;
        }
        if preset == Preset::Static && !components.contains("caddy") {
            continue;
        }
        if preset == Preset::Node && !components.contains("node") {
            continue;
        }
        if preset == Preset::Php && !components.contains("php") {
            continue;
        }
        let name = format!("smoke-{:?}-{}", preset, uuid::Uuid::new_v4().simple());
        let mut project = core.create(&projects_dir, &name, preset, true)?;
        if let Some(branch) = branch {
            let version = core
                .runtimes
                .list()
                .into_iter()
                .find(|r| {
                    r.installed
                        && r.artifact.component == project.spec.runtimes[0].component
                        && r.artifact.version.starts_with(branch)
                })
                .context("Required runtime branch is not installed")?
                .artifact
                .version;
            project.spec.runtimes[0].version = version;
            core.save_project(&project.id, project.spec.clone(), true)
                .await?;
        }
        if project.spec.preset == Preset::Node {
            // Observe the actual server executable, independently of the manifest selection.
            let server = PathBuf::from(&project.path).join("server.mjs");
            let source = std::fs::read_to_string(&server)?;
            std::fs::write(
                server,
                source.replace(
                    "res.setHeader('Content-Type'",
                    "res.setHeader('X-StackCabin-Runtime',process.version);res.setHeader('Content-Type'",
                ),
            )?;
            for manager in ["npm", "pnpm", "yarn"] {
                if manager == "npm"
                    || core
                        .runtimes
                        .list()
                        .iter()
                        .any(|r| r.installed && r.artifact.component == manager)
                {
                    core.supervisor
                        .run_task(&project, manager, &["--version".into()], "manager-smoke")
                        .await?;
                    println!(
                        "PASS {manager} with Node.js {}",
                        project.spec.runtimes[0].version
                    );
                }
            }
        }
        if project.spec.preset == Preset::Php {
            let index = PathBuf::from(&project.path).join("index.php");
            let source = std::fs::read_to_string(&index)?;
            std::fs::write(
                index,
                format!("<?php header('X-StackCabin-Runtime: '.PHP_VERSION); ?>{source}"),
            )?;
        }
        let status = core.start_project(&project.id).await?;
        let info = status
            .processes
            .iter()
            .find(|p| p.port.is_some())
            .context("No listening process")?;
        let fallback = status.fallback_url.context("No loopback fallback")?;
        let url = status.url.context("No routed URL")?;
        let proxy_port = url.rsplit(':').next().context("No proxy port")?;
        let runtime = match project.spec.preset {
            Preset::Node => Some(format!("v{}", project.spec.runtimes[0].version)),
            Preset::Php => Some(project.spec.runtimes[0].version.clone()),
            _ => None,
        };
        let routed = format!("http://127.0.0.1:{proxy_port}/");
        let host = format!("{}.localhost", project.id);
        assert_project_response(&routed, &host, runtime.as_deref()).await?;
        assert_project_response(&fallback, "127.0.0.1", runtime.as_deref()).await?;
        observations.push((routed, host, fallback, runtime));
        println!("PASS {} {:?} {}", project.spec.name, info.state, url);
        ids.push(project.id);
    }
    // Restart one managed runtime while its neighbours keep their existing routes.
    if let Some(index) = observations
        .iter()
        .rposition(|(_, _, _, runtime)| runtime.is_some())
    {
        let id = &ids[index];
        let old_pid = core
            .supervisor
            .statuses()
            .await
            .into_iter()
            .find(|status| &status.project_id == id)
            .and_then(|status| status.processes.iter().find_map(|p| p.pid))
            .context("Expected an owned runtime PID before restart")?;
        let status = core.restart_project(id).await?;
        let new_pid = status
            .processes
            .iter()
            .find_map(|p| p.pid)
            .context("Expected a healthy replacement process after restart")?;
        anyhow::ensure!(
            old_pid != new_pid,
            "Restart did not replace the runtime process"
        );
        let url = reqwest::Url::parse(
            status
                .url
                .as_deref()
                .context("Restarted project URL is missing")?,
        )?;
        observations[index].0 = format!(
            "http://127.0.0.1:{}/",
            url.port_or_known_default().context("Missing proxy port")?
        );
        observations[index].2 = status
            .fallback_url
            .context("Restarted fallback URL is missing")?;
        for (routed, host, fallback, runtime) in &observations {
            assert_project_response(routed, host, runtime.as_deref()).await?;
            assert_project_response(fallback, "127.0.0.1", runtime.as_deref()).await?;
        }
        println!("PASS project restart replaced its runtime process and all project routes serve their selected runtime");
    }
    if let Some(id) = ids.first() {
        // Exercise restart under the backup's existing project admission. Calling
        // the public start method here would conflict with that same operation.
        tokio::time::timeout(
            Duration::from_secs(45),
            core.backup(id, "running-project-backup"),
        )
        .await
        .context("Active project backup/restart timed out")??;
        anyhow::ensure!(
            core.supervisor.is_active(id).await,
            "Backup did not restart its running project"
        );
        let status = core
            .supervisor
            .statuses()
            .await
            .into_iter()
            .find(|status| &status.project_id == id)
            .context("Restarted project status is missing")?;
        let url = status.url.context("Restarted project URL is missing")?;
        let proxy_port = url
            .rsplit(':')
            .next()
            .context("Restarted proxy port is missing")?;
        observations[0].0 = format!("http://127.0.0.1:{proxy_port}/");
        observations[0].2 = status
            .fallback_url
            .context("Restarted fallback URL is missing")?;
        let (routed, host, fallback, runtime) = &observations[0];
        assert_project_response(routed, host, runtime.as_deref()).await?;
        assert_project_response(fallback, "127.0.0.1", runtime.as_deref()).await?;
        println!("PASS active project backup restarts its selected runtime without a conflicting operation");
    }
    // Database operations use real managed servers and OS credentials when explicitly requested.
    for engine in [DatabaseEngine::Mariadb, DatabaseEngine::Postgres] {
        let component = stackcabin_core::database::engine_id(&engine);
        if components.split(',').any(|c| c == component) {
            let project = core.create(
                &projects_dir,
                &format!("db-{component}-{}", uuid::Uuid::new_v4().simple()),
                Preset::Static,
                true,
            )?;
            let project = core.attach_database(&project.id, engine).await?;
            core.query_database(&project.id,"CREATE TABLE cabin_smoke (message VARCHAR(120)); INSERT INTO cabin_smoke VALUES ('hello database');").await?;
            let result = core
                .query_database(&project.id, "SELECT message FROM cabin_smoke;")
                .await?;
            anyhow::ensure!(
                result.contains("hello database"),
                "Database read/write failed"
            );
            let backup = core.backup(&project.id, "database-smoke").await?;
            let restored = core
                .restore(
                    std::path::Path::new(&backup.path),
                    &projects_dir.join(format!(
                        "restored-{component}-{}",
                        uuid::Uuid::new_v4().simple()
                    )),
                    true,
                )
                .await?;
            anyhow::ensure!(
                restored.spec.database.is_some(),
                "Database restore was not attached"
            );
            let result = core
                .query_database(&restored.id, "SELECT message FROM cabin_smoke;")
                .await?;
            anyhow::ensure!(
                result.contains("hello database"),
                "Restored database lost data"
            );
            println!("PASS {component} provision / read / write / dump / restore");
        }
    }
    for (routed, host, fallback, runtime) in observations {
        println!("Rechecking {host} with selected runtime {runtime:?}");
        for (url, probe_host) in [(&routed, host.as_str()), (&fallback, "127.0.0.1")] {
            if let Err(error) = assert_project_response(url, probe_host, runtime.as_deref()).await {
                diagnose_http_failure(&core, &routed, &host, &fallback).await;
                return Err(error);
            }
        }
    }
    println!(
        "PASS all {} projects remain reachable with their selected runtime",
        ids.len()
    );
    for id in ids {
        core.supervisor.stop(&id).await?;
        anyhow::ensure!(
            !core.supervisor.is_active(&id).await,
            "Project left running"
        );
    }
    core.shutdown().await;
    println!(
        "Native smoke passed on {PLATFORM}/{ARCH}. Workspace: {}",
        root.display()
    );
    Ok(())
}
