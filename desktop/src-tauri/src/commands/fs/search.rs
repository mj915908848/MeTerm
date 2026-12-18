use super::sensitive::{contains_private_key_header, is_sensitive_agent_grep_path};
use super::{normalize_path, resolve_agent_read_path, run_blocking};

// ─── Agent filesystem search (list / glob / grep) ───
//
// Three structured commands powering the TS-side ai-tools-search.ts
// helpers. Each command keeps the result well under any reasonable
// LLM context window by enforcing both per-result and total-output
// caps. They use std::fs / walkdir / globset / regex — none of which
// require unsafe code.

#[derive(serde::Serialize)]
pub struct AgentDirEntry {
    pub name: String,
    /// "file" | "dir" | "symlink" | "other"
    pub kind: String,
    pub size: u64,
    /// Modification time as a unix epoch in seconds.
    pub mtime: i64,
}

#[derive(serde::Serialize)]
pub struct AgentDirListing {
    pub path: String,
    pub entries: Vec<AgentDirEntry>,
    pub truncated: bool,
}

/// List the immediate contents of a directory. Does NOT recurse —
/// callers wanting recursive enumeration should use agent_glob_search
/// or run_command + find via the SSH path.
#[tauri::command]
pub async fn agent_list_directory(
    path: String,
    show_hidden: Option<bool>,
    max_entries: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<AgentDirListing, String> {
    run_blocking(move || {
        agent_list_directory_blocking(
            path,
            show_hidden,
            max_entries,
            workspace_root,
            approved_canonical_path,
        )
    })
    .await
}

fn agent_list_directory_blocking(
    path: String,
    show_hidden: Option<bool>,
    max_entries: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<AgentDirListing, String> {
    let resolved = normalize_path(&path);
    let p = resolve_agent_read_path(&path, &workspace_root, approved_canonical_path.as_deref())?;
    if !p.is_dir() {
        return Err(format!("not a directory: {}", resolved));
    }

    let show_hidden = show_hidden.unwrap_or(false);
    let cap = max_entries.unwrap_or(200).min(2000);

    let read = std::fs::read_dir(p).map_err(|e| format!("read_dir failed: {}", e))?;
    let mut entries: Vec<AgentDirEntry> = Vec::new();
    let mut truncated = false;

    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !show_hidden && name.starts_with('.') {
            continue;
        }
        if entries.len() >= cap {
            truncated = true;
            break;
        }
        let ft = entry.file_type().ok();
        let kind = match ft {
            Some(t) if t.is_dir() => "dir",
            Some(t) if t.is_symlink() => "symlink",
            Some(t) if t.is_file() => "file",
            _ => "other",
        }
        .to_string();
        let meta = entry.metadata().ok();
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let mtime = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        entries.push(AgentDirEntry {
            name,
            kind,
            size,
            mtime,
        });
    }

    Ok(AgentDirListing {
        path: resolved,
        entries,
        truncated,
    })
}

#[derive(serde::Serialize)]
pub struct GlobMatch {
    pub path: String,
    pub is_dir: bool,
}

/// Recursive glob search rooted at `cwd`. Skips the usual junk dirs
/// (.git, node_modules, target, dist, build, .next, .venv) so the
/// results stay focused on user code.
#[tauri::command]
pub async fn agent_glob_search(
    pattern: String,
    cwd: String,
    max_results: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<Vec<GlobMatch>, String> {
    run_blocking(move || {
        agent_glob_search_blocking(
            pattern,
            cwd,
            max_results,
            workspace_root,
            approved_canonical_path,
        )
    })
    .await
}

fn agent_glob_search_blocking(
    pattern: String,
    cwd: String,
    max_results: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<Vec<GlobMatch>, String> {
    use globset::{GlobBuilder, GlobMatcher};
    use walkdir::WalkDir;

    let root = resolve_agent_read_path(&cwd, &workspace_root, approved_canonical_path.as_deref())?;

    let cap = max_results.unwrap_or(200).min(2000);

    let glob = GlobBuilder::new(&pattern)
        .literal_separator(false)
        .case_insensitive(false)
        .build()
        .map_err(|e| format!("invalid glob pattern: {}", e))?;
    let matcher: GlobMatcher = glob.compile_matcher();

    let mut hits: Vec<GlobMatch> = Vec::new();

    let walker = WalkDir::new(&root)
        .follow_links(false)
        .max_depth(20)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            // Always allow the root itself.
            if e.depth() == 0 {
                return true;
            }
            // Prune well-known noise directories.
            if e.file_type().is_dir() {
                !matches!(
                    name.as_ref(),
                    ".git"
                        | "node_modules"
                        | "target"
                        | "dist"
                        | "build"
                        | ".next"
                        | ".venv"
                        | "__pycache__"
                )
            } else {
                true
            }
        });

    for entry in walker.flatten() {
        if hits.len() >= cap {
            break;
        }
        if entry.depth() == 0 {
            continue;
        }
        let rel = entry.path().strip_prefix(&root).unwrap_or(entry.path());
        let rel_str = rel.to_string_lossy();
        if matcher.is_match(rel.as_os_str()) || matcher.is_match(rel_str.as_ref()) {
            hits.push(GlobMatch {
                path: entry.path().to_string_lossy().to_string(),
                is_dir: entry.file_type().is_dir(),
            });
        }
    }

    Ok(hits)
}

#[derive(serde::Serialize)]
pub struct GrepHit {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(serde::Serialize)]
pub struct GrepResult {
    pub hits: Vec<GrepHit>,
    pub files_scanned: u32,
    pub truncated: bool,
}

/// Recursive content search via the `regex` crate. Skips binaries
/// (any file containing a NUL byte in the first 4 KB) and junk dirs.
/// `glob` optionally constrains which files are scanned.
#[tauri::command]
pub async fn agent_grep_search(
    pattern: String,
    path: String,
    glob: Option<String>,
    case_insensitive: Option<bool>,
    max_hits: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<GrepResult, String> {
    run_blocking(move || {
        agent_grep_search_blocking(
            pattern,
            path,
            glob,
            case_insensitive,
            max_hits,
            workspace_root,
            approved_canonical_path,
        )
    })
    .await
}

fn agent_grep_search_blocking(
    pattern: String,
    path: String,
    glob: Option<String>,
    case_insensitive: Option<bool>,
    max_hits: Option<usize>,
    workspace_root: String,
    approved_canonical_path: Option<String>,
) -> Result<GrepResult, String> {
    use globset::{GlobBuilder, GlobMatcher};
    use regex::RegexBuilder;
    use walkdir::WalkDir;

    let root = resolve_agent_read_path(&path, &workspace_root, approved_canonical_path.as_deref())?;
    if approved_canonical_path.is_none() && is_sensitive_agent_grep_path(&root, root.is_dir()) {
        return Ok(GrepResult {
            hits: Vec::new(),
            files_scanned: 0,
            truncated: false,
        });
    }

    let cap = max_hits.unwrap_or(100).min(1000);
    let ci = case_insensitive.unwrap_or(false);

    let re = RegexBuilder::new(&pattern)
        .case_insensitive(ci)
        .build()
        .map_err(|e| format!("invalid regex: {}", e))?;

    let glob_matcher: Option<GlobMatcher> = match glob {
        Some(g) if !g.is_empty() => Some(
            GlobBuilder::new(&g)
                .literal_separator(false)
                .build()
                .map_err(|e| format!("invalid glob filter: {}", e))?
                .compile_matcher(),
        ),
        _ => None,
    };

    let mut hits: Vec<GrepHit> = Vec::new();
    let mut files_scanned: u32 = 0;
    let mut truncated = false;

    let walker = WalkDir::new(&root)
        .follow_links(false)
        .max_depth(20)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            let is_dir = e.file_type().is_dir();
            let relative = e.path().strip_prefix(&root).unwrap_or(e.path());
            if e.depth() > 0 && is_sensitive_agent_grep_path(relative, is_dir) {
                return false;
            }
            if e.depth() == 0 {
                return true;
            }
            if is_dir {
                !matches!(
                    name.as_ref(),
                    ".git"
                        | "node_modules"
                        | "target"
                        | "dist"
                        | "build"
                        | ".next"
                        | ".venv"
                        | "__pycache__"
                )
            } else {
                true
            }
        });

    'outer: for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        if let Some(m) = &glob_matcher {
            let name = entry.file_name().to_string_lossy();
            if !m.is_match(name.as_ref()) {
                continue;
            }
        }

        // Hard cap per-file size at 1 MB to avoid pathological cases. Check
        // the size before reading: reading first pulled multi-GB files fully
        // into memory just to skip them.
        match entry.metadata() {
            Ok(meta) if meta.len() <= 1024 * 1024 => {}
            _ => continue,
        }
        // Cheap binary sniff: read up to 4 KB, bail on NUL.
        let path = entry.path();
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(_) => continue,
        };
        // The file may have grown since the metadata check.
        if bytes.len() > 1024 * 1024 {
            continue;
        }
        let head = &bytes[..bytes.len().min(4096)];
        if head.contains(&0u8) {
            continue;
        }
        if contains_private_key_header(&bytes)
            && !(approved_canonical_path.is_some() && entry.depth() == 0)
        {
            continue;
        }
        let content = match std::str::from_utf8(&bytes) {
            Ok(s) => s,
            Err(_) => continue,
        };
        files_scanned += 1;

        for (idx, line) in content.lines().enumerate() {
            if re.is_match(line) {
                if hits.len() >= cap {
                    truncated = true;
                    break 'outer;
                }
                hits.push(GrepHit {
                    path: path.to_string_lossy().to_string(),
                    line: (idx + 1) as u32,
                    text: line.to_string(),
                });
            }
        }
    }

    Ok(GrepResult {
        hits,
        files_scanned,
        truncated,
    })
}
