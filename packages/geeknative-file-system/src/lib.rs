//! App-private files for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::json;

/// `document` and `cache` are writable app-private directories. `bundle` is read-only on iOS and null elsewhere.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoragePaths {
    pub document: String,
    pub cache: String,
    pub bundle: Option<String>,
}

/// Free and total bytes, or null when the platform cannot report them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiskSpace {
    pub available: Option<u64>,
    pub total: Option<u64>,
}

/// Metadata for one file or directory. `md5` is set only when the caller asked for it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FileInfo {
    pub exists: bool,
    pub uri: String,
    pub size: Option<u64>,
    pub modification_time: Option<f64>,
    pub creation_time: Option<f64>,
    pub md5: Option<String>,
}

/// One child of a directory listing.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct DirectoryEntry {
    pub uri: String,
    pub name: String,
    pub kind: String,
}

/// Document, cache, and bundle directories.
pub async fn get_paths() -> Result<StoragePaths, PluginError> {
    invoke("file_system", "get_paths", &json!({})).await
}

/// Free and total disk space, in bytes.
pub async fn get_disk_space() -> Result<DiskSpace, PluginError> {
    invoke("file_system", "get_disk_space", &json!({})).await
}

/// Creates an empty file. `intermediates` creates missing parents. `overwrite` replaces an existing file.
pub async fn file_create(uri: &str, overwrite: bool, intermediates: bool) -> Result<(), PluginError> {
    invoke("file_system", "file_create", &CreateRequest { uri, overwrite, intermediates }).await
}

/// Writes UTF-8 text or base64 bytes. Exactly one of `text` and `base64` must be set.
pub async fn file_write(uri: &str, text: Option<&str>, base64: Option<&str>) -> Result<(), PluginError> {
    let payload = match (text, base64) {
        (Some(text), None) => json!({ "uri": uri, "text": text }),
        (None, Some(base64)) => json!({ "uri": uri, "base64": base64 }),
        _ => {
            return Err(PluginError {
                sdk: "file_system".to_string(),
                code: "invalid_argument".to_string(),
                message: "file_write needs exactly one of text or base64".to_string(),
                detail: None,
            })
        }
    };
    invoke("file_system", "file_write", &payload).await
}

/// Reads a file as UTF-8 text.
pub async fn file_read_text(uri: &str) -> Result<String, PluginError> {
    invoke("file_system", "file_read_text", &UriRequest { uri }).await
}

/// Reads a file and returns standard base64.
pub async fn file_read_bytes(uri: &str) -> Result<String, PluginError> {
    invoke("file_system", "file_read_bytes", &UriRequest { uri }).await
}

/// Deletes a file.
pub async fn file_delete(uri: &str) -> Result<(), PluginError> {
    invoke("file_system", "file_delete", &UriRequest { uri }).await
}

/// File metadata. Set `md5` to include a hex digest.
pub async fn file_info(uri: &str, md5: bool) -> Result<FileInfo, PluginError> {
    invoke("file_system", "file_info", &InfoRequest { uri, md5 }).await
}

/// Copies a file. Fails when the destination exists.
pub async fn file_copy(from: &str, to: &str) -> Result<(), PluginError> {
    invoke("file_system", "file_copy", &TransferRequest { from, to }).await
}

/// Moves a file. Fails when the destination exists.
pub async fn file_move(from: &str, to: &str) -> Result<(), PluginError> {
    invoke("file_system", "file_move", &TransferRequest { from, to }).await
}

/// Renames a file inside its parent directory. `name` is a single path segment.
pub async fn file_rename(uri: &str, name: &str) -> Result<(), PluginError> {
    invoke("file_system", "file_rename", &RenameRequest { uri, name }).await
}

/// Creates a directory. `intermediates` creates missing parents.
pub async fn directory_create(uri: &str, overwrite: bool, intermediates: bool) -> Result<(), PluginError> {
    invoke("file_system", "directory_create", &CreateRequest { uri, overwrite, intermediates }).await
}

/// Deletes a directory and everything inside it.
pub async fn directory_delete(uri: &str) -> Result<(), PluginError> {
    invoke("file_system", "directory_delete", &UriRequest { uri }).await
}

/// Lists one level of children.
pub async fn directory_list(uri: &str) -> Result<Vec<DirectoryEntry>, PluginError> {
    invoke("file_system", "directory_list", &UriRequest { uri }).await
}

/// Directory metadata.
pub async fn directory_info(uri: &str) -> Result<FileInfo, PluginError> {
    invoke("file_system", "directory_info", &InfoRequest { uri, md5: false }).await
}

/// Copies a directory. Fails when the destination exists.
pub async fn directory_copy(from: &str, to: &str) -> Result<(), PluginError> {
    invoke("file_system", "directory_copy", &TransferRequest { from, to }).await
}

/// Moves a directory. Fails when the destination exists.
pub async fn directory_move(from: &str, to: &str) -> Result<(), PluginError> {
    invoke("file_system", "directory_move", &TransferRequest { from, to }).await
}

/// Renames a directory inside its parent. `name` is a single path segment.
pub async fn directory_rename(uri: &str, name: &str) -> Result<(), PluginError> {
    invoke("file_system", "directory_rename", &RenameRequest { uri, name }).await
}

/// `true` when `path` is a `file://` URI or starts with `/`.
pub fn is_absolute(path: &str) -> bool {
    path.starts_with("file://") || path.starts_with('/')
}

/// Collapses `.` and `..` in a file URI or a plain path.
pub fn normalize(path: &str) -> String {
    let (prefix, rest) = if let Some(rest) = path.strip_prefix("file://") {
        ("file://", rest)
    } else {
        ("", path)
    };
    let absolute = rest.starts_with('/');
    let mut parts: Vec<String> = Vec::new();
    for segment in rest.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            if parts.pop().is_none() && !absolute {
                parts.push("..".to_string());
            }
            continue;
        }
        parts.push(segment.to_string());
    }
    let body = parts.join("/");
    if prefix == "file://" {
        format!("file:///{body}")
    } else if absolute {
        format!("/{body}")
    } else if body.is_empty() {
        ".".to_string()
    } else {
        body
    }
}

/// Joins `parts` onto `base`. An absolute part replaces the path so far.
pub fn join(base: &str, parts: &[&str]) -> String {
    let mut current = base.to_string();
    for part in parts {
        if is_absolute(part) {
            current = (*part).to_string();
            continue;
        }
        if current.ends_with('/') {
            current.push_str(part);
        } else {
            current.push('/');
            current.push_str(part);
        }
    }
    normalize(&current)
}

/// The last path segment. When `ext` is set and the name ends with it, that suffix is removed.
pub fn basename(path: &str, ext: Option<&str>) -> String {
    let normalized = normalize(path);
    let name = normalized.rsplit('/').next().unwrap_or("").to_string();
    match ext {
        Some(ext) if !ext.is_empty() && name.ends_with(ext) => name[..name.len() - ext.len()].to_string(),
        _ => name,
    }
}

/// The parent of `path`.
pub fn dirname(path: &str) -> String {
    let normalized = normalize(path);
    match normalized.rfind('/') {
        Some(index) => {
            let parent = &normalized[..index];
            if parent == "file://" {
                "file:///".to_string()
            } else if parent.is_empty() {
                "/".to_string()
            } else {
                parent.to_string()
            }
        }
        None => ".".to_string(),
    }
}

/// The extension, including the dot. A leading dot does not count.
pub fn extname(path: &str) -> String {
    let name = basename(path, None);
    match name.rfind('.') {
        Some(index) if index > 0 => name[index..].to_string(),
        _ => String::new(),
    }
}

#[derive(Serialize)]
struct UriRequest<'a> {
    uri: &'a str,
}

#[derive(Serialize)]
struct CreateRequest<'a> {
    uri: &'a str,
    overwrite: bool,
    intermediates: bool,
}

#[derive(Serialize)]
struct InfoRequest<'a> {
    uri: &'a str,
    md5: bool,
}

#[derive(Serialize)]
struct TransferRequest<'a> {
    from: &'a str,
    to: &'a str,
}

#[derive(Serialize)]
struct RenameRequest<'a> {
    uri: &'a str,
    name: &'a str,
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};

    #[test]
    fn path_helpers_collapse_file_uris() {
        assert!(is_absolute("file:///a"));
        assert!(is_absolute("/a"));
        assert!(!is_absolute("a/b"));
        assert_eq!(normalize("file:///a/b/../c"), "file:///a/c");
        assert_eq!(normalize("file:///a/../../b"), "file:///b");
        assert_eq!(join("file:///a", &["b", "c.txt"]), "file:///a/b/c.txt");
        assert_eq!(join("file:///a", &["file:///b", "c"]), "file:///b/c");
        assert_eq!(basename("file:///a/b/c.txt", None), "c.txt");
        assert_eq!(basename("file:///a/b/c.txt", Some(".txt")), "c");
        assert_eq!(dirname("file:///a/b/c.txt"), "file:///a/b");
        assert_eq!(dirname("file:///a"), "file:///");
        assert_eq!(extname("file:///a/b/archive.tar.gz"), ".gz");
        assert_eq!(extname("file:///a/.gitignore"), "");
    }

    #[tokio::test]
    async fn file_write_and_read_use_the_shared_plugin_host() {
        install_mock_plugin("file_system", |method, payload| match method {
            "file_write" => {
                assert!(payload.contains("hello.txt"));
                assert!(payload.contains("Hello"));
                assert!(!payload.contains("base64"));
                Ok(json!(null))
            }
            "file_read_text" => Ok(json!("Hello")),
            _ => panic!("{method}"),
        });
        file_write("file:///tmp/hello.txt", Some("Hello"), None).await.unwrap();
        let text = file_read_text("file:///tmp/hello.txt").await.unwrap();
        assert_eq!(text, "Hello");
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn file_write_rejects_both_text_and_base64() {
        let err = file_write("file:///tmp/hello.txt", Some("Hello"), Some("SGk=")).await.unwrap_err();
        assert_eq!(err.code, "invalid_argument");
    }
}
