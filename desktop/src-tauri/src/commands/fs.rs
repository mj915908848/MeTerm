pub mod search;
mod sensitive;

use sensitive::is_sensitive_agent_grep_path;

use tauri::{AppHandle, Manager, State};

use crate::AppLifecycleState;

/// Expand `~` prefix and on Windows convert WSL/MSYS paths to native paths.
fn normalize_path(path: &str) -> String {
    let mut s = path.to_string();

    // Expand ~ to home directory
    if s.starts_with("~/") || s == "~" {
        if let Some(home) = dirs::home_dir() {
            s = if s == "~" {
                home.display().to_string()
            } else {
                format!("{}{}", home.display(), &s[1..])
            };
        }
    }

    #[cfg(target_os = "windows")]
    {
        // Convert MSYS/Git Bash paths: /c/Users/... → C:\Users\...
        // Also handle file:// URL pathname: /C:/Users/... → C:\Users\...
        if let Some(rest) = s.strip_prefix('/') {
            if rest.len() >= 2
                && rest.as_bytes()[0].is_ascii_alphabetic()
                && rest.as_bytes()[1] == b'/'
            {
                let drive = rest.as_bytes()[0].to_ascii_uppercase() as char;
                s = format!("{}:{}", drive, rest[1..].replace('/', "\\"));
                return s;
            }
            if rest.len() >= 3
                && rest.as_bytes()[0].is_ascii_alphabetic()
                && rest.as_bytes()[1] == b':'
                && (rest.as_bytes()[2] == b'/' || rest.as_bytes()[2] == b'\\')
            {
                let drive = rest.as_bytes()[0].to_ascii_uppercase() as char;
                s = format!("{}:{}", drive, rest[2..].replace('/', "\\"));
                return s;
            }
        }

        // Convert WSL Linux paths: /home/... → \\wsl.localhost\<distro>\home\...
        if s.starts_with('/') {
            if let Ok(out) = std::process::Command::new("wsl.exe")
                .args(["-e", "wslpath", "-w", &s])
                .output()
            {
                if out.status.success() {
                    let win_path = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !win_path.is_empty() {
                        return win_path;
                    }
                }
            }
        }
    }

    s
}

/// Check whether a local path is a file, directory, or does not exist.
/// Returns "file", "dir", or "none".
#[tauri::command]
pub fn stat_path(path: String) -> String {
    let resolved = normalize_path(&path);
    let p = std::path::Path::new(&resolved);
    if p.is_dir() {
        "dir".to_string()
    } else if p.is_file() {
        "file".to_string()
    } else {
        "none".to_string()
    }
}

/// Open a local file or folder using the OS default handler.
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    let resolved = normalize_path(&path);

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&resolved)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("cmd")
            .args(["/c", "start", "", &resolved])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = resolved;
    Ok(())
}

/// Open a local file with the OS default *text editor*. Used for files
/// with uncommon extensions (e.g. `.jsonl`) that may have no default
/// handler registered — relying on the plain `open_path` would silently
/// do nothing in that case.
#[tauri::command]
pub fn open_text_file(path: String) -> Result<(), String> {
    let resolved = normalize_path(&path);

    #[cfg(target_os = "macos")]
    {
        // `open -t` forces the user's default text editor regardless of
        // whether the file extension has an associated application.
        std::process::Command::new("open")
            .args(["-t", &resolved])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("notepad.exe")
            .arg(&resolved)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = resolved;
    Ok(())
}

/// Run a filesystem-heavy command body off the main thread. Synchronous Tauri
/// commands run on the main (UI) thread, so a directory walk or a large read
/// froze every window until it finished.
async fn run_blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| format!("background task failed: {}", e))?
}

/// List file/directory names in a directory. Returns Vec<(name, is_dir)>.
#[tauri::command]
pub async fn list_dir_names(path: String) -> Result<Vec<(String, bool)>, String> {
    run_blocking(move || list_dir_names_blocking(path)).await
}

fn list_dir_names_blocking(path: String) -> Result<Vec<(String, bool)>, String> {
    let resolved = normalize_path(&path);
    let entries = std::fs::read_dir(&resolved).map_err(|e| e.to_string())?;
    let mut result = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
        result.push((name, is_dir));
    }
    Ok(result)
}

// ─── Background image management ───

/// Resolve an existing background candidate and return it only when the
/// canonical file remains inside the canonical backgrounds directory.
/// Missing paths and paths outside the directory are treated as no-ops.
fn canonical_background_file(
    bg_dir: &std::path::Path,
    candidate: &std::path::Path,
) -> Option<std::path::PathBuf> {
    let canonical_dir = std::fs::canonicalize(bg_dir).ok()?;
    let canonical_candidate = std::fs::canonicalize(candidate).ok()?;
    if canonical_candidate.is_file() && canonical_candidate.starts_with(canonical_dir) {
        Some(canonical_candidate)
    } else {
        None
    }
}

#[tauri::command]
pub async fn copy_background_image(
    app: AppHandle,
    source_path: String,
    old_path: Option<String>,
) -> Result<String, String> {
    use std::path::Path;

    // Canonicalize to resolve symlinks and prevent path traversal attacks
    let source = std::fs::canonicalize(&source_path)
        .map_err(|_| "source file does not exist or is inaccessible".to_string())?;
    if !source.is_file() {
        return Err("source path is not a regular file".to_string());
    }

    // Validate file extension
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    if !matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
    ) {
        return Err("unsupported image format".to_string());
    }

    // Get app data directory and create backgrounds subdirectory
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to get app data dir: {}", e))?;
    let bg_dir = app_data.join("backgrounds");
    std::fs::create_dir_all(&bg_dir)
        .map_err(|e| format!("failed to create backgrounds dir: {}", e))?;

    // Generate unique filename using timestamp
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis();
    let dest_name = format!("bg_{}.{}", ts, ext);
    let dest = bg_dir.join(&dest_name);

    // Copy the file
    std::fs::copy(&source, &dest).map_err(|e| format!("failed to copy image: {}", e))?;

    // Delete old background image if provided and it's inside our backgrounds dir
    if let Some(old) = old_path {
        if let Some(old_file) = canonical_background_file(&bg_dir, Path::new(&old)) {
            let _ = std::fs::remove_file(old_file);
        }
    }

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn delete_background_image(app: AppHandle, path: String) -> Result<(), String> {
    use std::path::Path;

    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to get app data dir: {}", e))?;
    let bg_dir = app_data.join("backgrounds");
    let target = Path::new(&path);

    // Only delete files inside our backgrounds directory (prevent path traversal)
    if let Some(canonical_target) = canonical_background_file(&bg_dir, target) {
        std::fs::remove_file(canonical_target)
            .map_err(|e| format!("failed to delete image: {}", e))?;
    }

    Ok(())
}

/// Take and return the initial open path from CLI args (consumed once).
#[tauri::command]
pub fn take_initial_open_path(state: State<'_, AppLifecycleState>) -> Option<String> {
    state
        .initial_open_path
        .lock()
        .ok()
        .and_then(|mut guard| guard.take())
}

// ─── Agent file I/O (unrestricted, sidecar-style) ───
//
// The Tauri `@tauri-apps/plugin-fs` API enforces a path scope. Static
// access is limited to chat history and the agent audit log; user-picked
// and dropped files are added dynamically by Tauri. The AI agent's
// `read_file` / `write_file` tools therefore cannot read arbitrary local
// files through the plugin — they hit a "path not allowed" error.
//
// These two commands bypass the plugin entirely and use std::fs,
// which is consistent with the rest of the agent's surface area:
// it already has full shell access via run_command, so allowing it
// to read/write arbitrary local files via a dedicated command does
// not expand the attack surface — it just gives a faster, cleaner
// path than round-tripping through the PTY.
//
// Returned as a JSON-friendly struct so the TS side can distinguish
// "binary" / "too large" / "permission denied" from real content.

#[derive(serde::Serialize)]
pub struct AgentReadResult {
    /// UTF-8 file content (None when binary or error).
    pub content: Option<String>,
    /// File size in bytes (always populated when stat succeeds).
    pub size: u64,
    /// True if the file looks binary (null bytes detected).
    pub is_binary: bool,
    /// True if the file exceeds the size limit and content was skipped.
    pub too_large: bool,
    /// True when `max_lines` cut the content short.
    pub truncated: bool,
    /// Total line count, when the whole file was scanned within `max_bytes`.
    pub total_lines: Option<u64>,
}

/// Resolve Agent read paths through symlinks and keep them within the active
/// terminal workspace unless the UI approved this exact canonical target.
fn resolve_agent_read_path(
    path: &str,
    workspace_root: &str,
    approved_canonical_path: Option<&str>,
) -> Result<std::path::PathBuf, String> {
    let resolved = normalize_path(path);
    let canonical_path = std::fs::canonicalize(&resolved)
        .map_err(|_| format!("path not found or inaccessible: {}", resolved))?;
    if let Some(approved) = approved_canonical_path {
        if canonical_path != std::path::Path::new(approved) {
            return Err(
                "read target changed after confirmation; review the new target and confirm again"
                    .into(),
            );
        }
        return Ok(canonical_path);
    }

    let canonical_root = std::fs::canonicalize(normalize_path(workspace_root))
        .map_err(|_| "terminal working directory is unavailable".to_string())?;
    if !canonical_path.starts_with(&canonical_root) {
        return Err(
            "path resolves outside the terminal working directory; explicit confirmation is required"
                .into(),
        );
    }
    if is_sensitive_agent_grep_path(&canonical_path, canonical_path.is_dir()) {
        return Err("path may contain credentials; explicit confirmation is required".into());
    }
    Ok(canonical_path)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentReadPathPreflight {
    pub canonical_path: String,
    pub requires_confirmation: bool,
}

/// Check that the target exists, then report its canonical location and
/// whether it needs explicit scope confirmation. Invalid targets stay errors.
#[tauri::command]
pub fn agent_read_path_requires_confirmation(
    path: String,
    workspace_root: String,
) -> Result<AgentReadPathPreflight, String> {
    let resolved = normalize_path(&path);
    let canonical_path = std::fs::canonicalize(&resolved)
        .map_err(|_| format!("path not found or inaccessible: {}", resolved))?;
    let canonical_root = if workspace_root.trim().is_empty() {
        None
    } else {
        std::fs::canonicalize(normalize_path(&workspace_root)).ok()
    };
    let requires_confirmation = match canonical_root {
        Some(root) => {
            !canonical_path.starts_with(&root)
                || is_sensitive_agent_grep_path(&canonical_path, canonical_path.is_dir())
        }
        None => true,
    };
    Ok(AgentReadPathPreflight {
        canonical_path: canonical_path.to_string_lossy().into_owned(),
        requires_confirmation,
    })
}

/// Read a local file by absolute / `~`-prefixed path.
/// Returns the UTF-8 content along with size + binary flag.
/// Errors are returned as Err(String) with a human-readable message.
#[tauri::command]
pub async fn agent_read_file(
    path: String,
    max_bytes: Option<u64>,
    max_lines: Option<u64>,
    start_line: Option<u64>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<AgentReadResult, String> {
    run_blocking(move || {
        agent_read_file_blocking(
            path,
            max_bytes,
            max_lines,
            start_line,
            workspace_root,
            approved_canonical_path,
        )
    })
    .await
}

fn agent_read_file_blocking(
    path: String,
    max_bytes: Option<u64>,
    max_lines: Option<u64>,
    start_line: Option<u64>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<AgentReadResult, String> {
    let resolved = normalize_path(&path);
    let p = resolve_agent_read_path(&path, &workspace_root, approved_canonical_path.as_deref())?;

    if !p.is_file() {
        return Err(format!("not a regular file: {}", resolved));
    }

    let meta = std::fs::metadata(&p).map_err(|e| format!("stat failed: {}", e))?;
    let size = meta.len();
    let cap = max_bytes.unwrap_or(10 * 1024 * 1024); // 10 MB default

    if let Some(max_lines) = max_lines {
        return read_line_range(&p, size, start_line.unwrap_or(1), max_lines, cap);
    }

    if size > cap {
        return Ok(AgentReadResult {
            content: None,
            size,
            is_binary: false,
            too_large: true,
            truncated: false,
            total_lines: None,
        });
    }

    let bytes = std::fs::read(&p).map_err(|e| format!("read failed: {}", e))?;

    // Binary detection: any NUL byte in the first 4KB.
    let head = &bytes[..bytes.len().min(4096)];
    if head.contains(&0u8) {
        return Ok(AgentReadResult {
            content: None,
            size,
            is_binary: true,
            too_large: false,
            truncated: false,
            total_lines: None,
        });
    }

    let content =
        String::from_utf8(bytes).map_err(|e| format!("file is not valid UTF-8: {}", e))?;

    Ok(AgentReadResult {
        content: Some(content),
        size,
        is_binary: false,
        too_large: false,
        truncated: false,
        total_lines: None,
    })
}

/// Bytes of content kept for a line-limited read, whatever the line count.
const HEAD_CONTENT_CAP: usize = 2 * 1024 * 1024;

/// Read only the first `max_lines` lines, streaming instead of loading the
/// whole file. The rest is scanned (up to `scan_cap` bytes, without being
/// kept) just to report the total line count.
fn read_line_range(
    p: &std::path::Path,
    size: u64,
    start_line: u64,
    max_lines: u64,
    scan_cap: u64,
) -> Result<AgentReadResult, String> {
    let file = std::fs::File::open(p).map_err(|e| format!("read failed: {}", e))?;
    let reader = std::io::BufReader::with_capacity(64 * 1024, file);
    read_lines_from(reader, size, start_line, max_lines, scan_cap)
}

/// Keep lines `start_line ..= start_line + max_lines - 1` (1-based) of
/// `reader`, streaming instead of loading the whole input. Lines before
/// the range are counted but not kept; the rest is scanned (up to
/// `scan_cap` bytes in total) just to report the total line count.
/// Shared by local reads and SFTP reads of remote files.
pub(crate) fn read_lines_from<R: std::io::BufRead>(
    mut reader: R,
    size: u64,
    start_line: u64,
    max_lines: u64,
    scan_cap: u64,
) -> Result<AgentReadResult, String> {
    // Binary detection: any NUL byte in the first 4KB.
    if reader
        .fill_buf()
        .map_err(|e| format!("read failed: {}", e))?
        .iter()
        .take(4096)
        .any(|b| *b == 0)
    {
        return Ok(AgentReadResult {
            content: None,
            size,
            is_binary: true,
            too_large: false,
            truncated: false,
            total_lines: None,
        });
    }

    let mut kept: Vec<u8> = Vec::new();
    let mut lines: u64 = 0;
    let mut newlines: u64 = 0;
    let mut scanned: u64 = 0;
    let mut truncated = false;
    // Skip the lines before the requested range without keeping them.
    let mut skip = start_line.max(1) - 1;
    let mut skipped: Vec<u8> = Vec::new();
    while skip > 0 && scanned < scan_cap {
        skipped.clear();
        let n = reader
            .read_until(b'\n', &mut skipped)
            .map_err(|e| format!("read failed: {}", e))?;
        if n == 0 {
            break;
        }
        scanned += n as u64;
        if skipped.last() == Some(&b'\n') {
            newlines += 1;
        }
        skip -= 1;
    }
    while lines < max_lines {
        let n = reader
            .read_until(b'\n', &mut kept)
            .map_err(|e| format!("read failed: {}", e))?;
        if n == 0 {
            break;
        }
        scanned += n as u64;
        lines += 1;
        if kept.last() == Some(&b'\n') {
            newlines += 1;
        }
        if kept.len() > HEAD_CONTENT_CAP {
            kept.truncate(HEAD_CONTENT_CAP);
            truncated = true;
            break;
        }
    }
    // The separator after the last kept line is not part of the content
    // (same shape as splitting on '\n' and keeping the first lines).
    if lines == max_lines && kept.last() == Some(&b'\n') {
        kept.pop();
    }

    // Count the remaining lines without keeping them.
    let mut buf = vec![0u8; 64 * 1024];
    let mut complete = true;
    loop {
        if scanned >= scan_cap {
            let more = !reader
                .fill_buf()
                .map_err(|e| format!("read failed: {}", e))?
                .is_empty();
            truncated |= more;
            complete = !more;
            break;
        }
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("read failed: {}", e))?;
        if n == 0 {
            break;
        }
        truncated = true;
        scanned += n as u64;
        newlines += buf[..n].iter().filter(|b| **b == b'\n').count() as u64;
    }

    let content = String::from_utf8(kept)
        .or_else(|e| {
            // A byte cap can split a multi-byte character; keep the valid part.
            let valid = e.utf8_error().valid_up_to();
            if truncated && valid > 0 {
                let mut bytes = e.into_bytes();
                bytes.truncate(valid);
                Ok(String::from_utf8(bytes).unwrap_or_default())
            } else {
                Err(e)
            }
        })
        .map_err(|e| format!("file is not valid UTF-8: {}", e))?;

    Ok(AgentReadResult {
        content: Some(content),
        size,
        is_binary: false,
        too_large: false,
        truncated,
        total_lines: complete.then_some(newlines + 1),
    })
}

/// Read a local file as raw bytes (for binary inputs like images
/// the user attaches via the file picker). Returned as a raw IPC body,
/// which the TS side receives as an ArrayBuffer — not a JSON number
/// array, which was several times the file size to encode and parse.
#[tauri::command]
pub async fn agent_read_file_bytes(
    path: String,
    max_bytes: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    run_blocking(move || read_file_bytes_blocking(&path, max_bytes))
        .await
        .map(tauri::ipc::Response::new)
}

fn read_file_bytes_blocking(path: &str, max_bytes: Option<u64>) -> Result<Vec<u8>, String> {
    let resolved = normalize_path(path);
    let p = std::path::Path::new(&resolved);
    if !p.is_file() {
        return Err(format!("not a regular file: {}", resolved));
    }
    let meta = std::fs::metadata(p).map_err(|e| format!("stat failed: {}", e))?;
    let cap = max_bytes.unwrap_or(10 * 1024 * 1024);
    if meta.len() > cap {
        return Err(format!(
            "file too large: {} bytes (limit {})",
            meta.len(),
            cap
        ));
    }
    std::fs::read(p).map_err(|e| format!("read failed: {}", e))
}

/// Canonical form of `path`, resolving the nearest existing ancestor when
/// the target itself does not exist yet (so symlinks are followed either way).
fn canonical_write_target(path: &std::path::Path) -> Option<std::path::PathBuf> {
    let mut missing: Vec<std::ffi::OsString> = Vec::new();
    let mut cursor = path.to_path_buf();
    loop {
        if let Ok(canonical) = std::fs::canonicalize(&cursor) {
            let mut out = canonical;
            for part in missing.iter().rev() {
                if part == ".." {
                    out.pop();
                } else if part != "." {
                    out.push(part);
                }
            }
            return Some(out);
        }
        match cursor.components().next_back()? {
            std::path::Component::Normal(name) => missing.push(name.to_os_string()),
            std::path::Component::ParentDir => missing.push("..".into()),
            std::path::Component::CurDir => {}
            _ => return None,
        }
        let parent = cursor.parent()?.to_path_buf();
        cursor = parent;
    }
}

/// Agent writes may go anywhere the user can write, except MeTerm's own
/// data and config directories: settings, saved connections, chat history
/// and the audit log live there, and an agent that could rewrite them
/// could, for example, switch itself to bypass mode or erase its audit
/// trail. Attachments are the one exception (they are agent inputs).
fn ensure_agent_write_allowed(app: &AppHandle, target: &std::path::Path) -> Result<(), String> {
    let Some(canonical) = canonical_write_target(target) else {
        return Err(format!("cannot resolve write target: {}", target.display()));
    };
    let resolver = app.path();
    let protected = [
        resolver.app_data_dir().ok(),
        resolver.app_config_dir().ok(),
        resolver.app_local_data_dir().ok(),
    ];
    for dir in protected.into_iter().flatten() {
        let Ok(dir) = std::fs::canonicalize(&dir) else {
            continue;
        };
        if canonical.starts_with(&dir) && !canonical.starts_with(dir.join("attachments")) {
            return Err(
                "writing into MeTerm's own data directory is not allowed for the agent".into(),
            );
        }
    }
    Ok(())
}

/// Write `bytes` to `path`. An existing file is replaced through a temp
/// file in the same directory and an atomic rename, so a crash mid-write
/// leaves the old content intact. Where the rename would lose something
/// (another owner, hard links; ACLs on Windows) the file is rewritten in
/// place as before.
fn store_local_file(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    // Replace what a symlink points to, not the link itself.
    let real = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(&real) {
        if meta.is_file() && replace_local_atomically(&real, &meta, bytes).is_ok() {
            return Ok(());
        }
    }
    std::fs::write(&real, bytes).map_err(|e| format!("write failed: {}", e))
}

#[cfg(unix)]
fn replace_local_atomically(
    path: &std::path::Path,
    target: &std::fs::Metadata,
    bytes: &[u8],
) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::MetadataExt;

    let refuse = || std::io::Error::other("cannot replace atomically");
    // A read-only file must keep failing the write, as it did in place.
    if target.nlink() > 1 || target.mode() & 0o200 == 0 {
        return Err(refuse());
    }
    let name = path.file_name().ok_or_else(refuse)?.to_string_lossy();
    let tag = &uuid::Uuid::new_v4().simple().to_string()[..8];
    let temp = path.with_file_name(format!(".{}.meterm-{}.tmp", name, tag));
    let result = (|| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        // Mode and group first, so a private file is never readable via the temp.
        file.set_permissions(target.permissions())?;
        let mine = file.metadata()?;
        if mine.uid() != target.uid() {
            return Err(refuse());
        }
        if mine.gid() != target.gid() {
            std::os::unix::fs::fchown(&file, None, Some(target.gid()))?;
        }
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

pub(super) const UNDO_LIMIT: u64 = 256 * 1024;

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct FileUndo {
    before: String,
    after: String,
}

#[derive(serde::Serialize)]
pub struct AgentWriteResult {
    pub size: u64,
    pub undo: Option<FileUndo>,
}

pub(super) fn file_undo(before: &str, after: &str) -> Option<FileUndo> {
    if before == after
        || before.len().max(after.len()) > UNDO_LIMIT as usize
        || before.contains('\0')
        || after.contains('\0')
    {
        return None;
    }
    Some(FileUndo {
        before: before.to_owned(),
        after: after.to_owned(),
    })
}

// A missing, unreadable, oversized or changed file must never be recreated
// or overwritten by an undo. Ordinary writes can proceed without a snapshot.
pub(super) fn prepare_write(
    previous: Option<String>,
    content: &str,
    expected: Option<&str>,
) -> Result<Option<FileUndo>, String> {
    if let Some(expected) = expected {
        if previous.as_deref() != Some(expected) {
            return Err("file_version_conflict".into());
        }
        return Ok(None);
    }
    Ok(previous.and_then(|old| file_undo(&old, content)))
}

fn undo_source(path: &std::path::Path) -> Option<String> {
    use std::io::Read;
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > UNDO_LIMIT {
        return None;
    }
    let mut text = String::new();
    std::fs::File::open(path)
        .ok()?
        .take(UNDO_LIMIT + 1)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() <= UNDO_LIMIT as usize).then_some(text)
}

// Preserve serialization of read/check/write and undo snapshots across windows.
static AGENT_FILE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Write a local file by absolute / `~`-prefixed path. Creates parent
/// directories as needed. Overwrites existing files.
#[tauri::command]
pub async fn agent_write_file(
    app: AppHandle,
    path: String,
    content: String,
    capture_undo: Option<bool>,
    expected_content: Option<String>,
) -> Result<AgentWriteResult, String> {
    run_blocking(move || {
        let _guard = AGENT_FILE_LOCK
            .lock()
            .map_err(|_| "agent file lock poisoned")?;
        let resolved = normalize_path(&path);
        let p = std::path::Path::new(&resolved);
        ensure_agent_write_allowed(&app, p)?;

        let previous = if capture_undo.unwrap_or(false) || expected_content.is_some() {
            undo_source(p)
        } else {
            None
        };
        let undo = prepare_write(previous, &content, expected_content.as_deref())?;
        if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("failed to create parent directory: {}", e))?;
            }
        }

        store_local_file(p, content.as_bytes())?;

        Ok(AgentWriteResult {
            size: content.len() as u64,
            undo,
        })
    })
    .await
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct AgentEditResult {
    pub undo: Option<FileUndo>,
    /// Number of occurrences replaced.
    pub replacements: usize,
    /// 1-based line of the first replacement in the edited file.
    pub first_line: usize,
    /// Size of the edited file in bytes.
    pub size: u64,
}

/// Replace `old` with `new` in `content`. `old` must occur exactly once
/// unless `replace_all` is set, so the model cannot edit the wrong spot
/// by accident. When the file uses CRLF line endings and the model sent
/// LF, the edit is matched (and written) with CRLF instead.
pub(crate) fn apply_text_edit(
    content: &str,
    old: &str,
    new: &str,
    replace_all: bool,
) -> Result<(String, AgentEditResult), String> {
    if old.is_empty() {
        return Err("old_string must not be empty; use write_file to create a file".into());
    }
    if old == new {
        return Err("old_string and new_string are identical; nothing to change".into());
    }
    let (old, new) = if !content.contains(old) && content.contains("\r\n") && !old.contains('\r') {
        (
            old.replace('\n', "\r\n"),
            new.replace("\r\n", "\n").replace('\n', "\r\n"),
        )
    } else {
        (old.to_string(), new.to_string())
    };
    let count = content.matches(old.as_str()).count();
    if count == 0 {
        return Err("old_string was not found in the file. Read the file again and copy the text exactly, including whitespace and indentation.".into());
    }
    if count > 1 && !replace_all {
        return Err(format!(
            "old_string occurs {} times in the file. Include more surrounding lines so it matches exactly once, or set replace_all to true.",
            count
        ));
    }
    let first = content.find(old.as_str()).unwrap_or(0);
    let first_line = content[..first].matches('\n').count() + 1;
    let edited = if replace_all {
        content.replace(old.as_str(), &new)
    } else {
        content.replacen(old.as_str(), &new, 1)
    };
    let size = edited.len() as u64;
    Ok((
        edited,
        AgentEditResult {
            undo: None,
            replacements: if replace_all { count } else { 1 },
            first_line,
            size,
        },
    ))
}

/// Largest file `agent_edit_file` / `sftp_edit_file` will load.
pub(crate) const AGENT_EDIT_MAX_BYTES: u64 = 10 * 1024 * 1024;

/// Edit a local file in place by exact string replacement.
#[tauri::command]
pub async fn agent_edit_file(
    app: AppHandle,
    path: String,
    old_string: String,
    new_string: String,
    replace_all: Option<bool>,
    capture_undo: Option<bool>,
) -> Result<AgentEditResult, String> {
    run_blocking(move || {
        let _guard = AGENT_FILE_LOCK
            .lock()
            .map_err(|_| "agent file lock poisoned")?;
        let resolved = normalize_path(&path);
        let p = std::path::Path::new(&resolved);
        ensure_agent_write_allowed(&app, p)?;
        if !p.is_file() {
            return Err(format!("not a regular file: {}", resolved));
        }
        let size = std::fs::metadata(p)
            .map_err(|e| format!("stat failed: {}", e))?
            .len();
        if size > AGENT_EDIT_MAX_BYTES {
            return Err(format!("file too large to edit ({} bytes)", size));
        }
        let bytes = std::fs::read(p).map_err(|e| format!("read failed: {}", e))?;
        let content =
            String::from_utf8(bytes).map_err(|_| "file is not valid UTF-8 text".to_string())?;
        let (edited, mut result) = apply_text_edit(
            &content,
            &old_string,
            &new_string,
            replace_all.unwrap_or(false),
        )?;
        if capture_undo.unwrap_or(false) && !p.is_symlink() {
            result.undo = file_undo(&content, &edited);
        }
        store_local_file(p, edited.as_bytes())?;
        Ok(result)
    })
    .await
}

/// Save user-dropped/picked attachment bytes to a stable location in
/// `<app-data>/attachments/`. Returns the absolute path so the agent
/// can feed it into upload_file / read_file / run_command. Parent
/// directory is created on demand. The on-disk filename is prefixed
/// with a timestamp + short random hash to avoid collisions when the
/// user drops two files with the same name.
///
/// The bytes arrive as the raw IPC body (a Uint8Array on the TS side) and
/// the file name in the `x-attachment-name` header, URI-encoded so that
/// non-ASCII names survive the header.
#[tauri::command]
pub async fn agent_save_attachment(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<AgentAttachmentInfo, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("attachment bytes must be sent as a raw body".to_string());
    };
    let name = request
        .headers()
        .get("x-attachment-name")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| urlencoding::decode(v).ok())
        .map(|v| v.into_owned())
        .unwrap_or_default();
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to get app data dir: {}", e))?;
    let att_dir = app_data.join("attachments");
    std::fs::create_dir_all(&att_dir)
        .map_err(|e| format!("failed to create attachments dir: {}", e))?;

    // Sanitize the filename: replace path separators so the user can't
    // escape the attachments dir via "../../etc/passwd"-style names.
    let safe_name: String = name
        .chars()
        .map(|c| {
            if c == '/' || c == '\\' || c == '\0' {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = safe_name.trim().trim_start_matches('.');
    let final_name = if trimmed.is_empty() {
        "attachment"
    } else {
        trimmed
    };

    // Timestamp + short random suffix for collision avoidance.
    // UUID v4 for collision-proof filenames (the uuid crate is already a dep).
    let id = uuid::Uuid::new_v4();
    let prefixed = format!("{}-{}", id, final_name);

    let dest = att_dir.join(&prefixed);
    let size = bytes.len() as u64;
    std::fs::write(&dest, bytes).map_err(|e| format!("write attachment failed: {}", e))?;

    Ok(AgentAttachmentInfo {
        path: dest.to_string_lossy().to_string(),
        size,
    })
}

/// Rotate the agent audit log once it passes this size.
const AUDIT_LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;
const AUDIT_LOG_FILE: &str = "agent-audit.jsonl";
const AUDIT_LOG_PREVIOUS: &str = "agent-audit.1.jsonl";

static AUDIT_LOG_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Append one line to the agent audit log, keeping it bounded: when the
/// file passes AUDIT_LOG_MAX_BYTES it becomes `agent-audit.1.jsonl`
/// (replacing the previous one) and a fresh file is started.
#[tauri::command]
pub async fn agent_audit_append(app: AppHandle, line: String) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to get app data dir: {}", e))?;
    run_blocking(move || append_audit_line(&dir, &line)).await
}

fn append_audit_line(dir: &std::path::Path, line: &str) -> Result<(), String> {
    use std::io::Write;

    let _guard = AUDIT_LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    std::fs::create_dir_all(dir).map_err(|e| format!("audit log dir: {}", e))?;
    let path = dir.join(AUDIT_LOG_FILE);
    if std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) >= AUDIT_LOG_MAX_BYTES {
        std::fs::rename(&path, dir.join(AUDIT_LOG_PREVIOUS))
            .map_err(|e| format!("audit log rotate: {}", e))?;
    }
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("audit log open: {}", e))?;
    let mut entry = line.trim_end_matches('\n').to_string();
    entry.push('\n');
    file.write_all(entry.as_bytes())
        .map_err(|e| format!("audit log write: {}", e))
}

#[derive(serde::Serialize)]
pub struct AgentAttachmentInfo {
    pub path: String,
    pub size: u64,
}

/// Remove an attachment file previously created by agent_save_attachment.
/// Only removes files that live inside `<app-data>/attachments/` — any
/// path outside that directory is rejected to prevent the frontend from
/// weaponizing this command into a general-purpose unlink.
#[tauri::command]
pub fn agent_delete_attachment(app: AppHandle, path: String) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to get app data dir: {}", e))?;
    let Ok(att_dir) = std::fs::canonicalize(app_data.join("attachments")) else {
        return Ok(()); // no attachments directory → nothing to delete
    };
    let target = std::path::Path::new(&path);
    // Resolve the parent only: `..` segments and symlinked directories
    // must not reach outside, but a symlink that is itself the attachment
    // is removed as a link rather than followed.
    let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
        return Err("attachment path is outside the managed attachments directory".to_string());
    };
    let Ok(parent) = std::fs::canonicalize(parent) else {
        return Ok(()); // already gone
    };
    if parent != att_dir || name == ".." || name == "." {
        return Err("attachment path is outside the managed attachments directory".to_string());
    }
    let target = parent.join(name);
    match std::fs::symlink_metadata(&target) {
        Ok(meta) if meta.is_file() || meta.file_type().is_symlink() => {
            std::fs::remove_file(&target).map_err(|e| format!("delete failed: {}", e))?;
        }
        _ => {}
    }
    Ok(())
}

/// Copy a local file (or ~/-prefixed / Windows-style) to another local
/// path. Used by the agent's upload_file / download_file tools when
/// BOTH endpoints are local — no SFTP involved. Parent directories are
/// created on demand. Uses std::fs::copy which is zero-copy on systems
/// that support it (macOS APFS clonefile, Linux CoW FS).
#[tauri::command]
pub async fn agent_copy_local_file(
    app: AppHandle,
    source_path: String,
    dest_path: String,
) -> Result<u64, String> {
    run_blocking(move || {
        let _guard = AGENT_FILE_LOCK
            .lock()
            .map_err(|_| "agent file lock poisoned")?;
        let src = normalize_path(&source_path);
        let dst = normalize_path(&dest_path);
        ensure_agent_write_allowed(&app, std::path::Path::new(&dst))?;
        let src_p = std::path::Path::new(&src);
        if !src_p.exists() {
            return Err(format!("source not found: {}", src));
        }
        if !src_p.is_file() {
            return Err(format!("source is not a regular file: {}", src));
        }
        let dst_p = std::path::Path::new(&dst);
        if let Some(parent) = dst_p.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("failed to create parent directory: {}", e))?;
            }
        }
        let bytes = std::fs::copy(src_p, dst_p).map_err(|e| format!("copy failed: {}", e))?;
        Ok(bytes)
    })
    .await
}

#[cfg(test)]
mod agent_fs_tests {
    use super::*;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("meterm-fs-{}-{}", tag, uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn head_read_keeps_only_requested_lines_and_counts_the_rest() {
        let dir = temp_dir("head");
        let file = dir.join("a.txt");
        std::fs::write(&file, "one\ntwo\nthree\nfour").unwrap();
        let r = read_line_range(&file, 18, 1, 2, 1024).unwrap();
        assert_eq!(r.content.as_deref(), Some("one\ntwo"));
        assert!(r.truncated);
        assert_eq!(r.total_lines, Some(4));

        let all = read_line_range(&file, 18, 1, 10, 1024).unwrap();
        assert_eq!(all.content.as_deref(), Some("one\ntwo\nthree\nfour"));
        assert!(!all.truncated);
        assert_eq!(all.total_lines, Some(4));

        // Past the scan cap the total is unknown but the head is still read.
        let capped = read_line_range(&file, 18, 1, 1, 4).unwrap();
        assert_eq!(capped.content.as_deref(), Some("one"));
        assert!(capped.truncated);
        assert_eq!(capped.total_lines, None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn line_range_skips_leading_lines() {
        let input = "one\ntwo\nthree\nfour";
        let r = read_lines_from(input.as_bytes(), 18, 2, 2, 1024).unwrap();
        assert_eq!(r.content.as_deref(), Some("two\nthree"));
        assert!(r.truncated);
        assert_eq!(r.total_lines, Some(4));
        let tail = read_lines_from(input.as_bytes(), 18, 4, 10, 1024).unwrap();
        assert_eq!(tail.content.as_deref(), Some("four"));
        assert!(!tail.truncated);
        let past = read_lines_from(input.as_bytes(), 18, 9, 10, 1024).unwrap();
        assert_eq!(past.content.as_deref(), Some(""));
        assert_eq!(past.total_lines, Some(4));
    }

    #[test]
    fn undo_requires_exact_content_including_newlines() {
        let undo = prepare_write(Some("a\r\n".into()), "b", None)
            .unwrap()
            .unwrap();
        assert_eq!(undo.before, "a\r\n");
        assert!(prepare_write(Some("b\n".into()), &undo.before, Some(&undo.after)).is_err());
        assert!(prepare_write(None, "a", Some("")).is_err());
        assert!(prepare_write(Some(String::new()), "a", Some(""))
            .unwrap()
            .is_none());
        assert!(file_undo("a\0", "b").is_none());
        assert!(file_undo("a", &"b".repeat(UNDO_LIMIT as usize + 1)).is_none());
        assert!(file_undo("a", "a").is_none());
    }

    #[test]
    fn text_edit_requires_a_unique_match() {
        let (out, r) = apply_text_edit("a\nport 80\nb\n", "port 80", "port 8080", false).unwrap();
        assert_eq!(out, "a\nport 8080\nb\n");
        assert_eq!(r.replacements, 1);
        assert_eq!(r.first_line, 2);
        assert!(apply_text_edit("x x", "x", "y", false)
            .unwrap_err()
            .contains("2 times"));
        let (all, r) = apply_text_edit("x x", "x", "y", true).unwrap();
        assert_eq!(all, "y y");
        assert_eq!(r.replacements, 2);
        assert!(apply_text_edit("abc", "zzz", "y", false)
            .unwrap_err()
            .contains("not found"));
        assert!(apply_text_edit("abc", "", "y", false).is_err());
    }

    #[test]
    fn text_edit_matches_crlf_files() {
        let (out, _) = apply_text_edit("a\r\nb\r\nc\r\n", "a\nb", "a\nB\nb", false).unwrap();
        assert_eq!(out, "a\r\nB\r\nb\r\nc\r\n");
    }

    #[test]
    fn head_read_flags_binary() {
        let dir = temp_dir("bin");
        let file = dir.join("b.bin");
        std::fs::write(&file, [1u8, 0, 2, 3]).unwrap();
        assert!(read_line_range(&file, 4, 1, 10, 1024).unwrap().is_binary);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn audit_log_rotates_past_the_size_limit() {
        let dir = temp_dir("audit");
        let path = dir.join(AUDIT_LOG_FILE);
        std::fs::write(&path, vec![b'x'; AUDIT_LOG_MAX_BYTES as usize]).unwrap();
        append_audit_line(&dir, "{\"a\":1}").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"a\":1}\n");
        assert_eq!(
            std::fs::metadata(dir.join(AUDIT_LOG_PREVIOUS))
                .unwrap()
                .len(),
            AUDIT_LOG_MAX_BYTES
        );
        append_audit_line(&dir, "{\"b\":2}\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "{\"a\":1}\n{\"b\":2}\n"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_target_resolves_missing_parents_through_existing_ancestors() {
        let dir = temp_dir("target");
        let canonical = std::fs::canonicalize(&dir).unwrap();
        let target = dir.join("new").join("..").join("x").join("f.txt");
        assert_eq!(
            canonical_write_target(&target).unwrap(),
            canonical.join("x").join("f.txt")
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn store_local_file_replaces_atomically_and_keeps_mode_and_links() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("store");
        let file = dir.join("app.conf");
        std::fs::write(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();
        let link = dir.join("link.conf");
        std::os::unix::fs::symlink(&file, &link).unwrap();

        store_local_file(&link, b"new").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        let mode = std::fs::metadata(&file).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o640);
        // No temp file left behind.
        let names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names.len(), 2, "{:?}", names);

        // A read-only file still refuses the write.
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o440)).unwrap();
        let is_root = std::fs::metadata("/proc/self")
            .map(|m| {
                use std::os::unix::fs::MetadataExt;
                m.uid() == 0
            })
            .unwrap_or(false);
        if !is_root {
            assert!(store_local_file(&file, b"other").is_err());
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        }
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();

        // A new file is created normally.
        store_local_file(&dir.join("fresh.txt"), b"hi").unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join("fresh.txt")).unwrap(),
            "hi"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
}
