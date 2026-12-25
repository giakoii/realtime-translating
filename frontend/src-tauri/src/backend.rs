//! Starts the database and the bundled backend when the app needs them.
//!
//! The backend ends by itself: it watches its standard input, which closes when this process
//! does, and saves the open meetings first. The database keeps running in Docker.

use std::{
    env,
    fs::File,
    io,
    net::{Ipv4Addr, SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Manager, State};

const DATABASE_PORT: u16 = 5432;
/// The default project name of the repository, so both ways of starting share one database.
const COMPOSE_PROJECT: &str = "realtime-translating";
const KEY_SERVICE: &str = "LinguaLive";
/// An earlier backend may still be saving its meetings.
const PORT_FREE_TIMEOUT: Duration = Duration::from_secs(30);
const STOP_TIMEOUT: Duration = Duration::from_secs(30);
const READY_TIMEOUT: Duration = Duration::from_secs(120);
const DOCKER_START_TIMEOUT: Duration = Duration::from_secs(180);
/// The first start downloads the PostgreSQL image.
const DATABASE_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Default)]
pub struct Backend {
    /// Held during a start, so a second request waits for the first one.
    starting: Mutex<()>,
    child: Mutex<Option<Child>>,
}

/// The page turns the code into a message for the user.
#[derive(Debug, serde::Serialize)]
pub struct StartError {
    code: &'static str,
    log: String,
}

/// Returns once the backend accepts connections on the port.
#[tauri::command(async)]
pub fn backend_start(
    app: AppHandle,
    backend: State<'_, Backend>,
    port: u16,
    provider: String,
) -> Result<(), StartError> {
    let log = app
        .path()
        .app_local_data_dir()
        .map(|dir| dir.join("backend.log"))
        .unwrap_or_else(|_| env::temp_dir().join("lingualive-backend.log"));
    start(&app, &backend, port, &provider, &log).map_err(|code| StartError {
        code,
        log: log.display().to_string(),
    })
}

/// Stops the backend this app started and returns whether there was one.
#[tauri::command(async)]
pub fn backend_stop(backend: State<'_, Backend>) -> Result<bool, String> {
    let child = backend.child.lock().map_err(|e| e.to_string())?.take();
    let Some(mut child) = child else {
        return Ok(false);
    };
    drop(child.stdin.take());
    if !wait_until(STOP_TIMEOUT, || !is_running(&mut child)) {
        child.kill().map_err(|e| e.to_string())?;
    }
    Ok(true)
}

#[tauri::command(async)]
pub fn ai_key_saved(provider: String) -> Result<bool, String> {
    Ok(saved_key(&provider)?.is_some())
}

/// Keeps the key in the Windows Credential Manager. An empty key removes it.
#[tauri::command(async)]
pub fn ai_key_save(provider: String, key: String) -> Result<(), String> {
    let entry = key_entry(&provider)?;
    let result = match key.trim() {
        "" => match entry.delete_credential() {
            Err(keyring::Error::NoEntry) => Ok(()),
            other => other,
        },
        key => entry.set_password(key),
    };
    result.map_err(|e| e.to_string())
}

fn key_entry(provider: &str) -> Result<keyring::Entry, String> {
    if !["gemini", "groq"].contains(&provider) {
        return Err("Unknown AI provider".into());
    }
    keyring::Entry::new(KEY_SERVICE, provider).map_err(|e| e.to_string())
}

fn saved_key(provider: &str) -> Result<Option<String>, String> {
    match key_entry(provider)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn start(
    app: &AppHandle,
    backend: &Backend,
    port: u16,
    provider: &str,
    log: &Path,
) -> Result<(), &'static str> {
    let _starting = backend.starting.lock().map_err(|_| "failed")?;
    let mut owned = backend.child.lock().map_err(|_| "failed")?;
    let running = owned.as_mut().is_some_and(is_running);
    drop(owned);
    if !running {
        let dir = bundle_dir(app).ok_or("not-bundled")?;
        let settings = provider_env(
            provider,
            |provider| saved_key(provider).ok().flatten(),
            |name| env::var(name).ok(),
        )
        .ok_or("no-key")?;
        if !wait_until(PORT_FREE_TIMEOUT, || !is_listening(port)) {
            return Err("port-busy");
        }
        let output = create_log(log).map_err(|_| "failed")?;
        // With its own DB_URL the user looks after the database.
        if env::var_os("DB_URL").is_none() && !is_listening(DATABASE_PORT) {
            start_database(&dir, &output)?;
        }
        let child = spawn(&dir, port, settings, output).map_err(|_| "failed")?;
        *backend.child.lock().map_err(|_| "failed")? = Some(child);
    }
    let mut exited = false;
    let ready = wait_until(READY_TIMEOUT, || {
        exited = match backend.child.lock() {
            Ok(mut child) => !child.as_mut().is_some_and(is_running),
            Err(_) => true,
        };
        exited || is_listening(port)
    });
    match (exited, ready) {
        (true, _) => Err("exited"),
        (false, true) => Ok(()),
        (false, false) => Err("timeout"),
    }
}

/// Where the installer puts the backend; missing in development builds.
fn bundle_dir(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().resource_dir().ok()?.join("backend");
    // Java does not understand the \\?\ form of a path.
    let dir = PathBuf::from(dir.to_string_lossy().trim_start_matches(r"\\?\"));
    dir.join("app.jar").exists().then_some(dir)
}

/// The environment for the chosen provider, or None without a key. No choice means the one
/// already set up in the environment.
fn provider_env(
    provider: &str,
    saved: impl Fn(&str) -> Option<String>,
    inherited: impl Fn(&str) -> Option<String>,
) -> Option<[(&'static str, String); 2]> {
    let groq = match provider {
        "" => inherited("GROQ_ENABLED").is_some_and(|value| value.eq_ignore_ascii_case("true")),
        chosen => chosen == "groq",
    };
    let (name, variable) = if groq {
        ("groq", "GROQ_API_KEY")
    } else {
        ("gemini", "GEMINI_API_KEY")
    };
    let key = saved(name)
        .or_else(|| inherited(variable))
        .filter(|key| !key.trim().is_empty())?;
    Some([("GROQ_ENABLED", groq.to_string()), (variable, key)])
}

fn create_log(path: &Path) -> io::Result<File> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    File::create(path)
}

fn spawn(
    dir: &Path,
    port: u16,
    settings: [(&'static str, String); 2],
    output: File,
) -> io::Result<Child> {
    let mut command = hidden(dir.join("runtime").join("bin").join("java.exe"));
    command
        .arg("-jar")
        .arg(dir.join("app.jar"))
        .arg("--app.exit-with-launcher=true")
        .env("SERVER_PORT", port.to_string())
        .envs(settings)
        .stdin(Stdio::piped())
        .stderr(output.try_clone()?)
        .stdout(output);
    command.spawn()
}

fn start_database(dir: &Path, log: &File) -> Result<(), &'static str> {
    let docker = |timeout, args: &[&str]| run(timeout, log, args);
    match docker(Duration::from_secs(30), &["version"]) {
        Err(_) => return Err("no-docker"),
        Ok(true) => {}
        Ok(false) => {
            if !docker(DOCKER_START_TIMEOUT, &["desktop", "start"]).unwrap_or(false) {
                return Err("docker-stopped");
            }
        }
    }
    let file = dir.join("compose.yaml").display().to_string();
    let up = [
        "compose",
        "-p",
        COMPOSE_PROJECT,
        "-f",
        &file,
        "up",
        "-d",
        "--wait",
    ];
    match docker(DATABASE_TIMEOUT, &up) {
        Ok(true) => Ok(()),
        _ => Err("database"),
    }
}

/// Runs docker and returns whether it succeeded in time. An error means it is not installed.
fn run(timeout: Duration, log: &File, args: &[&str]) -> io::Result<bool> {
    let mut child = hidden("docker")
        .args(args)
        .stdin(Stdio::null())
        .stdout(log.try_clone()?)
        .stderr(log.try_clone()?)
        .spawn()?;
    if !wait_until(timeout, || !is_running(&mut child)) {
        child.kill()?;
    }
    Ok(child.wait()?.success())
}

/// A console program that must not flash a window.
fn hidden(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn is_running(child: &mut Child) -> bool {
    matches!(child.try_wait(), Ok(None))
}

fn is_listening(port: u16) -> bool {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    TcpStream::connect_timeout(&address, Duration::from_millis(500)).is_ok()
}

fn wait_until(timeout: Duration, mut done: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        if done() {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn environment(provider: &str, saved: &[&str], inherited: &[(&str, &str)]) -> Option<String> {
        provider_env(
            provider,
            |name| saved.contains(&name).then(|| format!("saved-{name}")),
            |name| {
                let found = inherited.iter().find(|(key, _)| *key == name);
                found.map(|(_, value)| value.to_string())
            },
        )
        .map(|values| {
            values
                .map(|(name, value)| format!("{name}={value}"))
                .join(" ")
        })
    }

    #[test]
    fn a_saved_key_wins_over_the_environment() {
        let inherited = [("GEMINI_API_KEY", "env"), ("GROQ_ENABLED", "true")];
        assert_eq!(
            environment("gemini", &["gemini"], &inherited).as_deref(),
            Some("GROQ_ENABLED=false GEMINI_API_KEY=saved-gemini")
        );
        assert_eq!(
            environment("gemini", &[], &inherited).as_deref(),
            Some("GROQ_ENABLED=false GEMINI_API_KEY=env")
        );
    }

    #[test]
    fn without_a_choice_the_environment_decides() {
        let groq = [("GROQ_ENABLED", "TRUE"), ("GROQ_API_KEY", "env")];
        assert_eq!(
            environment("", &["gemini"], &groq).as_deref(),
            Some("GROQ_ENABLED=true GROQ_API_KEY=env")
        );
        assert_eq!(
            environment("", &["gemini"], &[]).as_deref(),
            Some("GROQ_ENABLED=false GEMINI_API_KEY=saved-gemini")
        );
    }

    #[test]
    fn a_missing_or_blank_key_is_reported() {
        assert_eq!(environment("groq", &["gemini"], &[]), None);
        assert_eq!(environment("", &[], &[("GEMINI_API_KEY", " ")]), None);
    }
}
