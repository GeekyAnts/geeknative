//! Photo, video, and album library for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`. iOS reads Photos. Android reads MediaStore.
//! Web has no library. Listing returns `unavailable`, and `create_asset` downloads the file.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// One page of the library.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AssetQuery {
    pub first: u32,
    pub after: Option<String>,
    pub media_type: String,
    pub album_id: Option<String>,
    pub sort: String,
}

impl AssetQuery {
    /// The first 20 photos, newest first.
    pub fn photos() -> Self {
        Self {
            first: 20,
            after: None,
            media_type: "photo".into(),
            album_id: None,
            sort: "creation_time_desc".into(),
        }
    }
}

/// One item in the library.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Asset {
    pub id: String,
    pub uri: String,
    pub filename: String,
    pub media_type: String,
    pub width: u32,
    pub height: u32,
    pub duration_ms: Option<u64>,
    pub creation_time_ms: i64,
}

/// A page of assets. `end_cursor` is opaque and only meaningful to the next `get_assets` call.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AssetPage {
    pub assets: Vec<Asset>,
    pub end_cursor: Option<String>,
    pub has_next_page: bool,
}

/// One album. On Android an album appears in `get_albums` once it contains an asset.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Album {
    pub id: String,
    pub title: String,
    pub asset_count: u32,
}

/// Assets to add to or remove from an album.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AlbumChange {
    pub album_id: String,
    pub asset_ids: Vec<String>,
}

/// Reads the library permission: `granted`, `denied`, `limited`, or `undetermined`.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("media_library", "get_permission", &serde_json::json!({})).await
}

/// Asks for read access. Returns the same states as [`get_permission`].
pub async fn request_permission() -> Result<String, PluginError> {
    invoke("media_library", "request_permission", &serde_json::json!({})).await
}

/// Asks for permission to save into the library. API 29 and later already have it.
pub async fn request_write_permission() -> Result<String, PluginError> {
    invoke("media_library", "request_write_permission", &serde_json::json!({})).await
}

/// Returns one page of assets. `first` of 0 becomes 20.
pub async fn get_assets(query: &AssetQuery) -> Result<AssetPage, PluginError> {
    let mut query = query.clone();
    if query.first == 0 {
        query.first = 20;
    }
    invoke("media_library", "get_assets", &query).await
}

/// Returns one asset by id.
pub async fn get_asset_info(id: &str) -> Result<Asset, PluginError> {
    invoke("media_library", "get_asset_info", &serde_json::json!({ "id": id })).await
}

/// Copies a local file into the library. Web downloads it instead.
pub async fn create_asset(local_uri: &str) -> Result<Asset, PluginError> {
    invoke("media_library", "create_asset", &serde_json::json!({ "local_uri": local_uri })).await
}

/// Deletes assets by id. Returns how many were deleted.
pub async fn delete_assets(ids: &[String]) -> Result<u32, PluginError> {
    invoke("media_library", "delete_assets", &serde_json::json!({ "ids": ids })).await
}

/// Lists albums the library can see.
pub async fn get_albums() -> Result<Vec<Album>, PluginError> {
    invoke("media_library", "get_albums", &serde_json::json!({})).await
}

/// Creates an album with `title`. Android lists it after the first asset is added.
pub async fn create_album(title: &str) -> Result<Album, PluginError> {
    invoke("media_library", "create_album", &serde_json::json!({ "title": title })).await
}

/// Adds assets to an album. Returns how many were added.
pub async fn add_assets_to_album(change: &AlbumChange) -> Result<u32, PluginError> {
    invoke("media_library", "add_assets_to_album", change).await
}

/// Removes assets from an album. The assets stay in the library. Returns how many were removed.
pub async fn remove_assets_from_album(change: &AlbumChange) -> Result<u32, PluginError> {
    invoke("media_library", "remove_assets_from_album", change).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct MockGuard;

    impl MockGuard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }

    impl Drop for MockGuard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    fn asset() -> serde_json::Value {
        json!({
            "id": "1",
            "uri": "file:///photos/1.jpg",
            "filename": "1.jpg",
            "media_type": "photo",
            "width": 4,
            "height": 2,
            "duration_ms": null,
            "creation_time_ms": 10
        })
    }

    #[tokio::test]
    async fn get_assets_sends_the_photo_query() {
        let _guard = MockGuard::install();
        install_mock_plugin("media_library", |method, payload| {
            assert_eq!(method, "get_assets");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["first"], 20);
            assert_eq!(body["media_type"], "photo");
            assert_eq!(body["sort"], "creation_time_desc");
            assert!(body["after"].is_null());
            Ok(json!({ "assets": [asset()], "end_cursor": "offset:20", "has_next_page": false }))
        });
        let page = get_assets(&AssetQuery::photos()).await.unwrap();
        assert_eq!(page.assets.len(), 1);
        assert_eq!(page.assets[0].filename, "1.jpg");
        assert_eq!(page.end_cursor.as_deref(), Some("offset:20"));
        assert!(!page.has_next_page);
    }

    #[tokio::test]
    async fn a_zero_page_size_becomes_twenty() {
        let _guard = MockGuard::install();
        install_mock_plugin("media_library", |_method, payload| {
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["first"], 20);
            Ok(json!({ "assets": [], "end_cursor": null, "has_next_page": false }))
        });
        let mut query = AssetQuery::photos();
        query.first = 0;
        let page = get_assets(&query).await.unwrap();
        assert!(page.assets.is_empty());
    }

    #[tokio::test]
    async fn permission_and_album_methods_call_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("media_library", |method, payload| {
            Ok(match method {
                "get_permission" => json!("limited"),
                "request_permission" => json!("granted"),
                "request_write_permission" => json!("granted"),
                "create_album" => {
                    let body: serde_json::Value = serde_json::from_str(payload).unwrap();
                    assert_eq!(body["title"], "Trip");
                    json!({ "id": "trip", "title": "Trip", "asset_count": 0 })
                }
                "add_assets_to_album" => {
                    let body: serde_json::Value = serde_json::from_str(payload).unwrap();
                    assert_eq!(body["album_id"], "trip");
                    assert_eq!(body["asset_ids"], json!(["1"]));
                    json!(1)
                }
                "delete_assets" => json!(1),
                "get_albums" => json!([{ "id": "trip", "title": "Trip", "asset_count": 1 }]),
                other => panic!("unexpected method {other}"),
            })
        });
        assert_eq!(get_permission().await.unwrap(), "limited");
        assert_eq!(request_permission().await.unwrap(), "granted");
        assert_eq!(request_write_permission().await.unwrap(), "granted");
        let album = create_album("Trip").await.unwrap();
        assert_eq!(album.id, "trip");
        let added = add_assets_to_album(&AlbumChange {
            album_id: "trip".into(),
            asset_ids: vec!["1".into()],
        })
        .await
        .unwrap();
        assert_eq!(added, 1);
        assert_eq!(delete_assets(&["1".into()]).await.unwrap(), 1);
        assert_eq!(get_albums().await.unwrap()[0].asset_count, 1);
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("media_library", |_method, _payload| {
            Err(("permission_denied".into(), "photo library permission was denied".into()))
        });
        let error = get_assets(&AssetQuery::photos()).await.unwrap_err();
        assert_eq!(error.sdk, "media_library");
        assert_eq!(error.code, "permission_denied");
    }

    #[tokio::test]
    async fn get_assets_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = get_assets(&AssetQuery::photos()).await.unwrap_err();
        assert_eq!(error.code, "not_installed");
    }
}
