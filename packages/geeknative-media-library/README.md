# geeknative-media-library

The photo, video, and audio library for a geeknative app. App Rust calls `geeknative_media_library::get_assets`, `geeknative_media_library::create_asset`, and the album methods. Cargo links this crate into `liblogic`. The iOS and Android hosts read Photos and MediaStore. Web has no library: listing, albums, and delete return `unavailable`, and `create_asset` downloads the file.

`get_permission` is `granted`, `denied`, `limited`, or `undetermined`. `limited` is the iOS limited library and Android's selected-photos grant. `get_assets` still returns the assets that grant includes.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-media-library
```

Set `INFOPLIST_KEY_NSPhotoLibraryUsageDescription` and `INFOPLIST_KEY_NSPhotoLibraryAddUsageDescription`. Android reads `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, and `READ_MEDIA_AUDIO` on API 33 and later, and `READ_EXTERNAL_STORAGE` before that. Saving on API 29 and later needs no write permission.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:media-library`, then `@geeknative/media-library` on npm.
