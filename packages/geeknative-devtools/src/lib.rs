//! UI execution tracking for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The host collector lives on the UI thread. Screens call the native `DevTools.track` API.
//! `snapshot`, `reset`, `pause`, and `resume` go through `geeknative-sdk-core`.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// One component or instance row in a [`Snapshot`].
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentMetrics {
    pub component: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_id: Option<String>,
    pub updates: u64,
    pub last_duration_ms: f64,
    pub average_duration_ms: f64,
    pub max_duration_ms: f64,
    pub last_updated: u64,
    pub normal: u64,
    pub hot_reload: u64,
    pub unknown: u64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub instances: Vec<ComponentMetrics>,
}

/// One recorded UI execution.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEvent {
    pub component: String,
    pub instance_id: String,
    pub platform: String,
    pub duration_ms: f64,
    pub reason: String,
    pub timestamp: u64,
}

/// Collector state returned by [`snapshot`].
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub paused: bool,
    pub total_updates: u64,
    pub components: Vec<ComponentMetrics>,
    pub history: Vec<UpdateEvent>,
}

/// Current metrics from the host collector.
pub async fn snapshot() -> Result<Snapshot, PluginError> {
    invoke("devtools", "snapshot", &serde_json::json!({})).await
}

/// Clears every counter and the recent history.
pub async fn reset() -> Result<(), PluginError> {
    invoke("devtools", "reset", &serde_json::json!({})).await
}

/// Stops recording new executions. Existing metrics stay.
pub async fn pause() -> Result<(), PluginError> {
    invoke("devtools", "pause", &serde_json::json!({})).await
}

/// Records executions again after [`pause`].
pub async fn resume() -> Result<(), PluginError> {
    invoke("devtools", "resume", &serde_json::json!({})).await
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

    #[tokio::test]
    async fn snapshot_reads_the_host_collector() {
        let _guard = MockGuard::install();
        install_mock_plugin("devtools", |method, payload| {
            assert_eq!(method, "snapshot");
            assert_eq!(payload, "{}");
            Ok(json!({
                "paused": false,
                "totalUpdates": 2,
                "components": [{
                    "component": "HomeScreen",
                    "updates": 2,
                    "lastDurationMs": 1.2,
                    "averageDurationMs": 1.0,
                    "maxDurationMs": 1.2,
                    "lastUpdated": 10,
                    "normal": 0,
                    "hotReload": 0,
                    "unknown": 2,
                    "instances": []
                }],
                "history": []
            }))
        });
        let snapshot = snapshot().await.unwrap();
        assert_eq!(snapshot.total_updates, 2);
        assert_eq!(snapshot.components[0].component, "HomeScreen");
        assert_eq!(snapshot.components[0].unknown, 2);
    }

    #[tokio::test]
    async fn reset_pause_and_resume_call_the_host() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("devtools", move |method, payload| {
            assert_eq!(payload, "{}");
            record.lock().unwrap().push(method.to_string());
            Ok(json!(null))
        });
        reset().await.unwrap();
        pause().await.unwrap();
        resume().await.unwrap();
        assert_eq!(seen.lock().unwrap().as_slice(), ["reset", "pause", "resume"]);
    }

    #[tokio::test]
    async fn snapshot_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = snapshot().await.unwrap_err();
        assert_eq!(error.sdk, "devtools");
        assert_eq!(error.code, "not_installed");
    }
}
