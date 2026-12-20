/// Keep recursive Agent search away from common credential stores and files.
/// Directory names are excluded at any depth; sensitive filenames and key/
/// certificate extensions are excluded wherever they appear.
pub(super) fn is_sensitive_agent_grep_path(path: &std::path::Path, is_dir: bool) -> bool {
    const CREDENTIAL_DIRS: &[&str] = &[".ssh", ".gnupg", ".aws", ".kube", ".docker"];
    const CREDENTIAL_PATHS: &[&[&str]] = &[
        &[".config", "google-chrome"],
        &[".config", "chromium"],
        &[".config", "microsoft-edge"],
        &[".config", "bravesoftware", "brave-browser"],
        &[".config", "gcloud"],
        &[".mozilla", "firefox"],
        &[".local", "share", "keyrings"],
        &["library", "application support", "google", "chrome"],
        &["library", "application support", "chromium"],
        &["library", "application support", "microsoft", "edge"],
        &[
            "library",
            "application support",
            "bravesoftware",
            "brave-browser",
        ],
        &["library", "application support", "firefox", "profiles"],
        &["library", "safari"],
        &["library", "containers", "com.apple.safari"],
        &["appdata", "local", "google", "chrome", "user data"],
        &["appdata", "local", "microsoft", "edge", "user data"],
        &["appdata", "roaming", "mozilla", "firefox", "profiles"],
        &["appdata", "roaming", "microsoft", "credentials"],
        &["appdata", "local", "microsoft", "credentials"],
        &["appdata", "local", "microsoft", "vault"],
    ];

    let components: Vec<String> = path
        .components()
        .map(|component| component.as_os_str().to_string_lossy().to_ascii_lowercase())
        .collect();
    if components
        .iter()
        .any(|component| CREDENTIAL_DIRS.contains(&component.as_str()))
        || CREDENTIAL_PATHS.iter().any(|sequence| {
            components.windows(sequence.len()).any(|window| {
                window
                    .iter()
                    .zip(sequence.iter())
                    .all(|(component, expected)| component.as_str() == *expected)
            })
        })
    {
        return true;
    }

    if is_dir {
        return false;
    }

    let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    let file_name = file_name.to_ascii_lowercase();

    if file_name.starts_with(".env")
        || file_name.starts_with(".secret")
        || file_name.starts_with(".token")
        || file_name.starts_with(".credentials")
        || matches!(
            file_name.as_str(),
            ".netrc"
                | ".npmrc"
                | ".pypirc"
                | ".git-credentials"
                | "auth.json"
                | "credentials"
                | "credential"
                | "secrets"
                | "token"
                | "password"
                | "passwords"
                | "id_rsa"
                | "id_ed25519"
                | "id_ecdsa"
                | "id_dsa"
                | "terraform.tfstate"
        )
        || [
            "credentials.",
            "credential.",
            "secrets.",
            "token.",
            "secret",
            "password",
        ]
        .iter()
        .any(|prefix| file_name.starts_with(*prefix))
        || ["id_rsa.", "id_ed25519.", "id_ecdsa.", "id_dsa."]
            .iter()
            .any(|prefix| file_name.starts_with(*prefix))
    {
        return true;
    }

    let extension = std::path::Path::new(&file_name)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default();
    matches!(
        extension,
        "pem"
            | "key"
            | "p8"
            | "p12"
            | "pfx"
            | "der"
            | "crt"
            | "cer"
            | "jks"
            | "keystore"
            | "p7b"
            | "p7c"
    ) || file_name.ends_with(".tfstate")
        || file_name.ends_with(".tfstate.backup")
}

/// Detect PEM private-key blocks even when the containing file has an
/// otherwise innocuous name or extension.
pub(super) fn contains_private_key_header(bytes: &[u8]) -> bool {
    let sample = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
    sample.lines().any(|line| {
        let line = line.trim();
        line.starts_with("-----begin ") && line.ends_with(" private key-----")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_excludes_sensitive_paths_and_disguised_keys() {
        assert!(is_sensitive_agent_grep_path(".ssh".as_ref(), true));
        assert!(is_sensitive_agent_grep_path("secrets.pem".as_ref(), false));
        assert!(!is_sensitive_agent_grep_path("notes.txt".as_ref(), false));
        assert!(contains_private_key_header(
            b"notes\n-----BEGIN OPENSSH PRIVATE KEY-----\n"
        ));
        assert!(!contains_private_key_header(b"ordinary notes"));
    }
}
