//! Remote names travel on stdin, never in shell syntax. Both transports write
//! into a private local staging tree; only a finished tree or archive is published.
use super::*;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use russh::{client, Channel, ChannelMsg};
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{self, Read, Seek, Write};
use tempfile::{tempdir_in, NamedTempFile};

const MAX_ENTRIES: usize = 200_000;
const MAX_BYTES: u64 = 512 * 1024 * 1024 * 1024;
const TAR: &str = "tar -czf - -C / --null -T -";
type Exec = Channel<client::Msg>;

#[derive(serde::Deserialize)]
pub struct Bundle {
    paths: Vec<String>,
    archive: bool,
}

struct Plan {
    roots: BTreeSet<String>,
    prefix: String,
}

fn valid_name(name: &str) -> bool {
    if name.is_empty()
        || matches!(name, "." | "..")
        || name.contains(['/', '\\'])
        || name.chars().any(char::is_control)
    {
        return false;
    }
    if cfg!(windows) {
        let stem = name
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end()
            .to_ascii_uppercase();
        if name.contains([':', '<', '>', '"', '|', '?', '*'])
            || name.ends_with(['.', ' '])
            || matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || ["COM", "LPT"].iter().any(|key| {
                stem.strip_prefix(key)
                    .is_some_and(|s| s.chars().count() == 1 && "123456789¹²³".contains(s))
            })
        {
            return false;
        }
    }
    true
}

impl Plan {
    fn new(paths: Vec<String>) -> Result<Self, String> {
        if paths.is_empty() || paths.len() > MAX_ENTRIES {
            return Err("Invalid selection size".into());
        }
        let mut roots = BTreeSet::new();
        let mut prefix = None::<String>;
        for path in paths {
            let path = path
                .strip_prefix('/')
                .ok_or("Expected absolute remote path")?;
            if path.len() > 4096 || !path.split('/').all(valid_name) {
                return Err(format!("Unsupported path: {path}"));
            }
            let base = prefix
                .get_or_insert_with(|| path[..path.rfind('/').map_or(0, |n| n + 1)].to_owned());
            while !path.starts_with(base.as_str()) {
                base.pop();
                base.truncate(base.rfind('/').map_or(0, |n| n + 1));
            }
            roots.insert(path.to_owned());
        }
        let all = roots.clone();
        roots.retain(|p| !p.match_indices('/').any(|(i, _)| all.contains(&p[..i])));
        Ok(Self {
            roots,
            prefix: prefix.unwrap_or_default(),
        })
    }

    fn relative<'a>(&self, raw: &'a str) -> io::Result<&'a str> {
        let path = raw.strip_prefix("./").unwrap_or(raw).trim_end_matches('/');
        if path.len() > 4096
            || !path.split('/').all(valid_name)
            || !(self.roots.contains(path)
                || path
                    .match_indices('/')
                    .any(|(i, _)| self.roots.contains(&path[..i])))
        {
            return Err(io::Error::other(format!("Unexpected archive entry: {raw}")));
        }
        path.strip_prefix(&self.prefix)
            .ok_or_else(|| io::Error::other("Invalid archive prefix"))
    }
}

struct Job {
    runtime: tokio::runtime::Handle,
    ctrl: tokio::sync::mpsc::Receiver<DownloadSignal>,
    cancel: CancellationToken,
    id: u32,
    events: tauri::ipc::Channel<SessionDownloadEvent>,
    last: Instant,
    bytes: u64,
}

impl Job {
    fn check(&mut self) -> io::Result<()> {
        if self.cancel.is_cancelled()
            || (!self.ctrl.is_empty()
                && self
                    .runtime
                    .block_on(wait_download_ctrl(&mut self.ctrl, &self.cancel, || false)))
        {
            self.cancel.cancel();
            return Err(io::Error::other("Download cancelled"));
        }
        Ok(())
    }

    fn advance(&mut self, len: usize) -> io::Result<()> {
        self.check()?;
        self.bytes += len as u64;
        if self.bytes > MAX_BYTES {
            return Err(io::Error::other("Bundle exceeds 512 GiB"));
        }
        if self.last.elapsed() >= DOWNLOAD_PROGRESS_INTERVAL {
            send_event(
                &self.events,
                SessionDownloadEvent::Progress {
                    transfer_id: self.id,
                    written: self.bytes,
                    total_size: 0,
                },
            )
            .map_err(io::Error::other)?;
            self.last = Instant::now();
        }
        Ok(())
    }

    fn wait<T>(&self, op: impl std::future::Future<Output = T>) -> io::Result<T> {
        self.runtime.block_on(async {
            tokio::select! {
                _=self.cancel.cancelled()=>Err(io::Error::other("Download cancelled")),
                result=tokio::time::timeout(Duration::from_secs(60),op)=>result.map_err(io::Error::other),
            }
        })
    }

    fn receive(&mut self, ch: &mut Exec, plan: &Plan, out: &mut File) -> io::Result<bool> {
        let mut names = Vec::new();
        for root in &plan.roots {
            names.extend_from_slice(b"./");
            names.extend_from_slice(root.as_bytes());
            names.push(0);
            if names.len() > 128 * 1024 {
                return Ok(false);
            }
        }
        if self
            .wait(async {
                ch.exec(true, TAR).await?;
                ch.data(names.as_slice()).await?;
                ch.eof().await
            })?
            .is_err()
        {
            return Ok(false);
        }
        let mut success = false;
        loop {
            self.check()?;
            match self.wait(ch.wait())? {
                Some(ChannelMsg::Data { data }) => {
                    self.advance(data.len())?;
                    out.write_all(&data)?;
                }
                Some(ChannelMsg::ExitStatus { exit_status }) => success = exit_status == 0,
                Some(ChannelMsg::Failure) => return Ok(false),
                Some(ChannelMsg::Close) | None => break,
                _ => {}
            }
        }
        Ok(success && self.bytes > 0)
    }

    fn sftp(
        &mut self,
        sftp: &russh_sftp::client::SftpSession,
        plan: &Plan,
        tree: &Path,
    ) -> io::Result<()> {
        let mut queue: Vec<_> = plan.roots.iter().cloned().collect();
        let mut count = queue.len();
        let mut buf = vec![0; 128 * 1024];
        while let Some(remote) = queue.pop() {
            self.check()?;
            let src = format!("/{remote}");
            let local = tree.join(plan.relative(&remote)?);
            let attrs = self
                .wait(sftp.symlink_metadata(src.clone()))?
                .map_err(io::Error::other)?;
            // is_regular() tests flag containment. A symlink (0xa000)
            // also contains the regular-file bit (0x8000).
            let kind = attrs.file_type();
            if kind.is_dir() {
                fs::create_dir_all(local.parent().unwrap())?;
                fs::create_dir(local)?;
                for child in self.wait(sftp.read_dir(src))?.map_err(io::Error::other)? {
                    let name = child.file_name();
                    if matches!(name.as_str(), "." | "..") {
                        continue;
                    }
                    count += 1;
                    if !valid_name(&name) || count > MAX_ENTRIES {
                        return Err(io::Error::other("Unsupported entry or too many files"));
                    }
                    queue.push(format!("{remote}/{name}"));
                }
            } else if kind.is_file() {
                fs::create_dir_all(local.parent().unwrap())?;
                let mut dst = File::create_new(local)?;
                let mut file = self.wait(sftp.open(src))?.map_err(io::Error::other)?;
                let mut size = 0;
                loop {
                    self.check()?;
                    let n = self.wait(file.read(&mut buf))??;
                    if n == 0 {
                        break;
                    }
                    self.advance(n)?;
                    dst.write_all(&buf[..n])?;
                    size += n as u64;
                }
                if attrs.size.is_some_and(|s| s != size) {
                    return Err(io::Error::other(format!("Size changed: {remote}")));
                }
            } else {
                return Err(io::Error::other(format!(
                    "Unsupported link or special file: {remote}"
                )));
            }
        }
        Ok(())
    }
}

fn unpack(
    input: &mut File,
    plan: &Plan,
    tree: &Path,
    mut check: impl FnMut() -> io::Result<()>,
) -> io::Result<()> {
    input.rewind()?;
    let mut tar = tar::Archive::new(GzDecoder::new(input));
    let mut missing = plan.roots.clone();
    let mut written = 0u64;
    let mut buf = vec![0; 128 * 1024];
    for (i, entry) in tar.entries()?.enumerate() {
        check()?;
        let mut entry = entry?;
        let raw = String::from_utf8(entry.path_bytes().into_owned()).map_err(io::Error::other)?;
        let rel = plan.relative(&raw)?;
        missing.remove(&format!("{}{rel}", plan.prefix));
        let dst = tree.join(rel);
        if i >= MAX_ENTRIES || entry.size() > MAX_BYTES - written {
            return Err(io::Error::other("Bundle exceeds extraction limits"));
        }
        written += entry.size();
        fs::create_dir_all(dst.parent().unwrap())?;
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            fs::create_dir(dst)?;
        } else if kind.is_file() {
            let mut file = File::create_new(dst)?;
            let mut left = entry.size();
            while left > 0 {
                check()?;
                let n = entry.read(&mut buf)?;
                if n == 0 {
                    return Err(io::Error::other("Truncated tar entry"));
                }
                file.write_all(&buf[..n])?;
                left -= n as u64;
            }
        } else {
            return Err(io::Error::other(format!(
                "Unsupported link or special file: {rel}"
            )));
        }
    }
    if !missing.is_empty() {
        return Err(io::Error::other("Incomplete archive"));
    }
    // Consume the gzip trailer, including the CRC, before exposing any output.
    let decoder = tar.into_inner();
    if io::copy(&mut decoder.take(1024 * 1024), &mut io::sink())? >= 1024 * 1024 {
        return Err(io::Error::other("Unexpected tar padding"));
    }
    Ok(())
}

struct CheckedReader<'a> {
    file: File,
    job: &'a mut Job,
}
impl Read for CheckedReader<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.job.check()?;
        self.file.read(buf)
    }
}

fn pack(tree: &Path, dest: &Path, job: &mut Job) -> io::Result<()> {
    let mut out = NamedTempFile::new_in(dest.parent().unwrap())?;
    let mut archive = tar::Builder::new(GzEncoder::new(out.as_file_mut(), Compression::fast()));
    for entry in walkdir::WalkDir::new(tree).min_depth(1) {
        job.check()?;
        let entry = entry?;
        let name = entry.path().strip_prefix(tree).map_err(io::Error::other)?;
        if entry.file_type().is_dir() {
            archive.append_dir(name, entry.path())?;
        } else if entry.file_type().is_file() {
            let file = File::open(entry.path())?;
            let mut header = tar::Header::new_gnu();
            header.set_size(file.metadata()?.len());
            header.set_mode(0o644);
            archive.append_data(&mut header, name, CheckedReader { file, job })?;
        } else {
            return Err(io::Error::other("Unexpected staged link"));
        }
    }
    archive.into_inner()?.finish()?;
    job.check()?;
    out.persist_noclobber(dest).map_err(|err| err.error)?;
    Ok(())
}

fn transfer(
    job: &mut Job,
    session: &Session,
    plan: Plan,
    dest: &Path,
    archive: bool,
    channel: Option<Exec>,
) -> io::Result<()> {
    let parent = dest
        .parent()
        .ok_or_else(|| io::Error::other("Missing destination folder"))?;
    if !dest.is_absolute() || dest.try_exists()? {
        return Err(io::Error::other("Destination must be a new absolute path"));
    }
    let stage = tempdir_in(parent)?;
    let tree = stage.path().join("files");
    fs::create_dir(&tree)?;
    let mut received = false;
    if let Some(mut ch) = channel {
        let mut temp = tempfile::tempfile_in(stage.path())?;
        let outcome = job.receive(&mut ch, &plan, &mut temp);
        let _ = job
            .runtime
            .block_on(async { tokio::time::timeout(Duration::from_secs(3), ch.close()).await });
        if outcome? {
            unpack(&mut temp, &plan, &tree, || job.check())?;
            received = true;
        }
    }
    if !received {
        job.check()?;
        job.bytes = 0;
        let sftp = job
            .wait(session_sftp(session))?
            .map_err(io::Error::other)?
            .ok_or_else(|| io::Error::other(SFTP_UNAVAILABLE))?;
        job.sftp(&sftp, &plan, &tree)?;
    }
    job.check()?;
    if archive {
        pack(&tree, dest, job)?;
    } else {
        if fs::symlink_metadata(dest).is_ok() {
            return Err(io::Error::other("Destination already exists"));
        }
        fs::rename(&tree, dest)?;
    }
    Ok(())
}

async fn open_channel(session: &Session) -> Option<Exec> {
    use crate::server::terminal::ssh::SshHandler;
    if *session.executor_type.lock().unwrap() != "ssh" {
        return None;
    }
    let handle = session
        .ssh_exec_handle
        .lock()
        .await
        .as_ref()?
        .downcast_ref::<Arc<tokio::sync::Mutex<Option<client::Handle<SshHandler>>>>>()?
        .clone();
    let guard = handle.lock().await;
    guard.as_ref()?.channel_open_session().await.ok()
}

pub(super) async fn run(
    session: Arc<Session>,
    bundle: Bundle,
    save_path: String,
    ctrl: tokio::sync::mpsc::Receiver<DownloadSignal>,
    transfer_id: u32,
    events: tauri::ipc::Channel<SessionDownloadEvent>,
    cancel: CancellationToken,
) -> Result<(), String> {
    let plan = Plan::new(bundle.paths)?;
    let channel = tokio::select! {
        _ = cancel.cancelled() => return send_event(&events, SessionDownloadEvent::Cancelled { transfer_id }),
        result = tokio::time::timeout(Duration::from_secs(15), open_channel(&session)) => result.ok().flatten(),
    };
    let mut job = Job {
        runtime: tokio::runtime::Handle::current(),
        ctrl,
        cancel: cancel.clone(),
        id: transfer_id,
        events: events.clone(),
        last: Instant::now(),
        bytes: 0,
    };
    let dest = PathBuf::from(&save_path);
    let result = tokio::task::spawn_blocking(move || {
        transfer(&mut job, &session, plan, &dest, bundle.archive, channel).map(|()| job.bytes)
    })
    .await
    .map_err(|e| e.to_string())?;
    match result {
        Ok(total_size) => send_event(
            &events,
            SessionDownloadEvent::Completed {
                transfer_id,
                total_size,
                save_path,
            },
        ),
        Err(_) if cancel.is_cancelled() => {
            send_event(&events, SessionDownloadEvent::Cancelled { transfer_id })
        }
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive(entries: &[(&str, tar::EntryType)]) -> File {
        let mut out = tar::Builder::new(GzEncoder::new(
            tempfile::tempfile().unwrap(),
            Compression::fast(),
        ));
        for &(name, kind) in entries {
            let data: &[u8] = if kind.is_file() { b"payload" } else { b"" };
            let mut h = tar::Header::new_gnu();
            h.set_size(data.len() as u64);
            h.set_mode(0o644);
            h.set_entry_type(kind);
            out.append_data(&mut h, name, data).unwrap();
        }
        out.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn preserves_nested_names_empty_dirs_and_deduplicates_roots() {
        use tar::EntryType::{Directory, Regular};
        let plan = Plan::new(vec![
            "/srv/logs".into(),
            "/srv/logs/a".into(),
            "/srv/a".into(),
        ])
        .unwrap();
        assert_eq!(plan.roots.len(), 2);
        let tree = tempfile::tempdir().unwrap();
        let mut data = archive(&[
            ("srv/logs", Directory),
            ("srv/logs/empty", Directory),
            ("srv/logs/a", Regular),
            ("srv/a", Regular),
        ]);
        unpack(&mut data, &plan, tree.path(), || Ok(())).unwrap();
        assert!(tree.path().join("logs/empty").is_dir());
        for file in ["a", "logs/a"] {
            assert_eq!(fs::read(tree.path().join(file)).unwrap(), b"payload");
        }
    }

    #[test]
    fn rejects_escape_and_unselected_entries() {
        let plan = Plan::new(vec!["/srv/a".into()]).unwrap();
        for path in [
            "srv/a/../b",
            "srv/a\\escape",
            "/srv/a",
            "srv/ab",
            "srv/a/./b",
        ] {
            assert!(plan.relative(path).is_err());
        }
        assert_eq!(
            plan.relative("./srv/a/-name with ' quotes").unwrap(),
            "a/-name with ' quotes"
        );
        for path in ["/", "relative", "/../a", "/foo//x"] {
            assert!(Plan::new(vec![path.into()]).is_err());
        }
    }

    #[test]
    fn rejects_links_collisions_and_incomplete_archives() {
        use tar::EntryType::{Regular, Symlink};
        let plan = Plan::new(vec!["/a".into()]).unwrap();
        for mut data in [
            archive(&[("a", Symlink)]),
            archive(&[("a", Regular), ("a", Regular)]),
            archive(&[]),
        ] {
            let tree = tempfile::tempdir().unwrap();
            assert!(unpack(&mut data, &plan, tree.path(), || Ok(())).is_err());
        }
        let mut broken = archive(&[("a", Regular)]);
        broken
            .set_len(broken.metadata().unwrap().len() - 4)
            .unwrap();
        let tree = tempfile::tempdir().unwrap();
        assert!(unpack(&mut broken, &plan, tree.path(), || Ok(())).is_err());
    }

    #[test]
    fn cancelled_extraction_stops_before_writing() {
        let mut data = archive(&[("a", tar::EntryType::Regular)]);
        let tree = tempfile::tempdir().unwrap();
        let plan = Plan::new(vec!["/a".into()]).unwrap();
        assert!(
            unpack(&mut data, &plan, tree.path(), || Err(io::Error::other(
                "cancelled"
            )))
            .is_err()
        );
        assert!(!tree.path().join("a").exists());
    }
}
