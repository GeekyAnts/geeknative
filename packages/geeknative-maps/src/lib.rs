//! Map camera, markers, and tap events for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The screen places `MapView` from this package. That view draws the camera and markers stored here.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Center and zoom of the map. `zoom` is a Web Mercator level from 1 to 18.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MapCamera {
    pub latitude: f64,
    pub longitude: f64,
    pub zoom: f64,
}

/// A pin on the map.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MapMarker {
    pub id: String,
    pub latitude: f64,
    pub longitude: f64,
    pub title: String,
}

/// One tap or camera change since the last [`take_events`] call.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MapEvent {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

/// Moves the map. The host clamps zoom to 1...18.
pub async fn set_camera(camera: &MapCamera) -> Result<(), PluginError> {
    invoke("maps", "set_camera", camera).await
}

/// The camera the map is showing.
pub async fn get_camera() -> Result<MapCamera, PluginError> {
    invoke("maps", "get_camera", &serde_json::json!({})).await
}

/// Replaces every marker.
pub async fn set_markers(markers: &[MapMarker]) -> Result<(), PluginError> {
    invoke("maps", "set_markers", markers).await
}

/// The markers on the map.
pub async fn get_markers() -> Result<Vec<MapMarker>, PluginError> {
    invoke("maps", "get_markers", &serde_json::json!({})).await
}

/// Taps and camera moves since the last call, then clears that list.
///
/// This package has no listeners. Call this when the app needs the events.
/// `kind` is `map_click`, `marker_click`, or `camera_move`. A marker tap is only `marker_click`.
pub async fn take_events() -> Result<Vec<MapEvent>, PluginError> {
    invoke("maps", "take_events", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct Guard;
    impl Guard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }
    impl Drop for Guard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    #[tokio::test]
    async fn set_camera_uses_the_shared_plugin_host() {
        let _guard = Guard::install();
        install_mock_plugin("maps", |method, payload| {
            assert_eq!(method, "set_camera");
            assert!(payload.contains("12.97"));
            Ok(json!(null))
        });
        set_camera(&MapCamera { latitude: 12.97, longitude: 77.59, zoom: 12.0 }).await.unwrap();
    }

    #[tokio::test]
    async fn take_events_returns_a_marker_click() {
        let _guard = Guard::install();
        install_mock_plugin("maps", |method, _payload| {
            assert_eq!(method, "take_events");
            Ok(json!([{
                "kind": "marker_click",
                "id": "cafe",
                "latitude": 12.97,
                "longitude": 77.59,
                "title": "Cafe"
            }]))
        });
        let events = take_events().await.unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, "marker_click");
        assert_eq!(events[0].id.as_deref(), Some("cafe"));
    }
}
