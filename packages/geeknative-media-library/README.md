# geeknative-media-library

The photo, video, and audio library for a geeknative app. App Rust calls `geeknative_media_library::get_assets`, `geeknative_media_library::create_asset`, and the album methods. Cargo links this crate into `liblogic`. The iOS and Android hosts read Photos and MediaStore. Web has no library: listing, albums, and delete return `unavailable`, and `create_asset` downloads the file.

`get_permission` is `granted`, `denied`, `limited`, or `undetermined`. `limited` is the iOS limited library and Android's selected-photos grant. `get_assets` still returns the assets that grant includes.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-media-library
```

Set `INFOPLIST_KEY_NSPhotoLibraryUsageDescription` and `INFOPLIST_KEY_NSPhotoLibraryAddUsageDescription`. Android reads `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, and `READ_MEDIA_AUDIO` on API 33 and later, and `READ_EXTERNAL_STORAGE` before that. Saving on API 29 and later needs no write permission.

| Function | What it does |
|---|---|
| `get_permission() -> Result<String, PluginError>` | Reads the library permission: `granted`, `denied`, `limited`, or `undetermined`. |
| `request_permission() -> Result<String, PluginError>` | Asks for read access. Returns the same states as `get_permission`. |
| `request_write_permission() -> Result<String, PluginError>` | Asks for permission to save into the library. API 29 and later already have it. |
| `get_assets(query) -> Result<AssetPage, PluginError>` | Returns one page of assets. `first` of 0 becomes 20. |
| `get_asset_info(id) -> Result<Asset, PluginError>` | Returns one asset by id. |
| `create_asset(local_uri) -> Result<Asset, PluginError>` | Copies a local file into the library. Web downloads it instead. |
| `delete_assets(ids) -> Result<u32, PluginError>` | Deletes assets by id. Returns how many were deleted. |
| `get_albums() -> Result<Vec<Album>, PluginError>` | Lists albums the library can see. |
| `create_album(title) -> Result<Album, PluginError>` | Creates an album with `title`. Android lists it after the first asset is added. |
| `add_assets_to_album(change) -> Result<u32, PluginError>` | Adds assets to an album. Returns how many were added. |
| `remove_assets_from_album(change) -> Result<u32, PluginError>` | Removes assets from an album. The assets stay in the library. Returns how many were removed. |

`AssetQuery::photos()` asks for the first 20 photos, newest first.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:media-library`, then `@geeknative/media-library` on npm.
