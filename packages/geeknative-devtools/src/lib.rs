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
