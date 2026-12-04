//! Host-driven location engine. Rust validates, correlates, and queues.
//! The host performs every permission prompt and location read.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};

#[cfg(not(target_arch = "wasm32"))]
mod ffi;
#[cfg(target_arch = "wasm32")]
mod wasm_api;

pub const PROTOCOL: u32 = 1;
const QUEUE_CAP: usize = 32;

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    pub accuracy: String,
    pub distance_interval: f64,
    pub time_interval_ms: u64,
    pub timeout_ms: u64,
    pub maximum_age_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationFix {
    pub latitude: f64,
    pub longitude: f64,
    pub accuracy: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altitude_accuracy: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading: Option<f64>,
    pub timestamp: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Permission {
    Unknown,
    Granted { precise: bool },
    Denied { can_ask_again: bool },
    Restricted,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Provider {
    Unknown,
    Available,
    Disabled,
    Unavailable,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Phase {
    AwaitingPermission,
    AwaitingFix,
}

#[derive(Clone, Debug)]
struct Pending {
    kind: PendingKind,
    options: Options,
    generation: u64,
    phase: Phase,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum PendingKind {
    Permission,
    Current,
    LastKnown,
}

#[derive(Clone, Debug)]
struct Tracking {
    session_id: String,
    generation: u64,
    options: Options,
    phase: Phase,
    started: bool,
    last: Option<LocationFix>,
}

/// Device state the host read before this call. Absent fields leave the engine cache alone.
#[derive(Clone, Debug, Default)]
struct Facts {
    permission: Option<Permission>,
    can_ask_again: Option<bool>,
    provider: Option<Provider>,
    now_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    RequestPermission { request_id: String, precise: bool },
    GetCurrentLocation {
        request_id: String,
        generation: u64,
        accuracy: String,
        timeout_ms: u64,
        maximum_age_ms: u64,
    },
    GetLastKnownLocation { request_id: String, generation: u64 },
    StartLocationUpdates {
        session_id: String,
        generation: u64,
        accuracy: String,
        distance_interval: f64,
        time_interval_ms: u64,
    },
    StopLocationUpdates { session_id: String, generation: u64 },
    UpdateLocationConfig {
        session_id: String,
        generation: u64,
        accuracy: String,
        distance_interval: f64,
        time_interval_ms: u64,
    },
    EmitLocationResult {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        session_id: Option<String>,
        location: LocationFix,
    },
    EmitBusinessEvent { kind: String, payload: Value },
    EmitError {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        session_id: Option<String>,
        code: String,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<LocationFix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub can_ask_again: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precise: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

impl Event {
    fn is_coalescable(&self) -> bool {
        self.kind == "location" && self.request_id.is_none()
    }
}

#[derive(Clone, Debug)]
pub(crate) enum Input {
    Initialize,
    RequestPermission { request_id: String, facts: Facts },
    StartTracking { session_id: String, options: Options, facts: Facts },
    StopTracking { session_id: Option<String> },
    GetCurrentLocation { request_id: String, options: Options, facts: Facts },
    GetLastKnown { request_id: String, facts: Facts },
    UpdateConfig { options: Options },
    CancelRequest { request_id: String },
    PermissionChanged {
        request_id: Option<String>,
        status: String,
        can_ask_again: bool,
        precise: bool,
    },
    ProviderStatusChanged { status: String },
    LocationReceived {
        request_id: Option<String>,
        session_id: Option<String>,
        generation: u64,
        location: Value,
        now_ms: u64,
    },
    LocationFailed {
        request_id: Option<String>,
        session_id: Option<String>,
        generation: u64,
        code: String,
        message: String,
        now_ms: u64,
    },
    CurrentLocationResult {
        request_id: String,
        generation: u64,
        location: Option<Value>,
        code: Option<String>,
        message: Option<String>,
        now_ms: u64,
    },
    Background,
    Foreground,
    Reset,
}

pub struct Engine {
    generation: u64,
    initialized: bool,
    foreground: bool,
    permission: Permission,
    can_ask_again: bool,
    provider: Provider,
    now_ms: u64,
    pending: BTreeMap<String, Pending>,
    tracking: Option<Tracking>,
    events: VecDeque<Event>,
}

impl Engine {
    pub fn new() -> Self {
        Self {
            generation: 0,
            initialized: false,
            foreground: true,
            permission: Permission::Unknown,
            can_ask_again: true,
            provider: Provider::Unknown,
            now_ms: 0,
            pending: BTreeMap::new(),
            tracking: None,
            events: VecDeque::new(),
        }
    }

    pub(crate) fn handle(&mut self, input: Input) -> Vec<Action> {
        if let Some(now) = input.now_ms() {
            if now > 0 {
                self.now_ms = now;
            }
        }
        if !self.initialized && !matches!(input, Input::Initialize | Input::Reset) {
            return vec![self.error(None, None, "internal", "location engine is not initialized", None)];
        }
        match input {
            Input::Initialize => {
                self.initialized = true;
                self.foreground = true;
                Vec::new()
            }
            Input::Reset => self.reset_state(),
            Input::RequestPermission { request_id, facts } => self.request_permission(request_id, facts),
            Input::GetCurrentLocation { request_id, options, facts } => self.begin_fix(request_id, options, PendingKind::Current, facts),
            Input::GetLastKnown { request_id, facts } => {
                let mut options = default_options(true);
                options.maximum_age_ms = u64::MAX;
                self.begin_fix(request_id, options, PendingKind::LastKnown, facts)
            }
            Input::StartTracking { session_id, options, facts } => self.start_tracking(session_id, options, facts),
            Input::StopTracking { session_id } => self.stop_tracking(session_id, "stopped"),
            Input::UpdateConfig { options } => self.update_config(options),
            Input::CancelRequest { request_id } => self.cancel_request(request_id),
            Input::PermissionChanged {
                request_id,
                status,
                can_ask_again,
                precise,
            } => self.permission_changed(request_id, &status, can_ask_again, precise),
            Input::ProviderStatusChanged { status } => self.provider_changed(&status),
            Input::LocationReceived {
                request_id,
                session_id,
                generation,
                location,
                now_ms: _,
            } => self.location_arrived(request_id, session_id, generation, Some(location), None, None),
            Input::LocationFailed {
                request_id,
                session_id,
                generation,
                code,
                message,
                now_ms: _,
            } => self.location_arrived(request_id, session_id, generation, None, Some(code), Some(message)),
            Input::CurrentLocationResult {
                request_id,
                generation,
                location,
                code,
                message,
                now_ms: _,
            } => self.location_arrived(Some(request_id), None, generation, location, code, message),
            Input::Background => self.background(),
            Input::Foreground => self.foreground(),
        }
    }

    pub fn take_events(&mut self) -> Vec<Event> {
        self.events.drain(..).collect()
    }

    pub fn reset(&mut self) -> Vec<Action> {
        self.reset_state()
    }

    fn reset_state(&mut self) -> Vec<Action> {
        let mut actions = Vec::new();
        if let Some(tracking) = self.tracking.take() {
            if tracking.started {
                actions.push(Action::StopLocationUpdates {
                    session_id: tracking.session_id.clone(),
                    generation: tracking.generation,
                });
            }
            self.push_event(tracking_event(&tracking.session_id, "reset"));
        }
        let ids: Vec<String> = self.pending.keys().cloned().collect();
        for id in ids {
            actions.push(self.error(
                Some(id),
                None,
                "request_cancelled",
                "request cancelled",
                Some("reset".into()),
            ));
        }
        self.pending.clear();
        self.permission = Permission::Unknown;
        self.can_ask_again = true;
        self.provider = Provider::Unknown;
        self.foreground = true;
        self.initialized = false;
        self.generation = self.generation.saturating_add(1);
        actions
    }

    fn request_permission(&mut self, request_id: String, facts: Facts) -> Vec<Action> {
        if request_id.is_empty() {
            return vec![self.error(None, None, "invalid_configuration", "requestId is required", None)];
        }
        if self.pending.contains_key(&request_id) {
            return vec![self.error(Some(request_id), None, "invalid_configuration", "requestId is already in use", None)];
        }
        self.apply_facts(facts);
        if let Permission::Granted { precise } = self.permission {
            return vec![self.permission_event(Some(request_id), "granted", true, precise)];
        }
        if let Permission::Restricted = self.permission {
            return vec![self.error(Some(request_id), None, "permission_restricted", "location permission is restricted", None)];
        }
        if let Permission::Denied { can_ask_again: false } = self.permission {
            return vec![self.error(Some(request_id), None, "permission_denied", "location permission was denied", None)];
        }
        self.pending.insert(
            request_id.clone(),
            Pending {
                kind: PendingKind::Permission,
                options: default_options(true),
                generation: 0,
                phase: Phase::AwaitingPermission,
            },
        );
        vec![Action::RequestPermission {
            request_id,
            precise: true,
        }]
    }

    fn begin_fix(&mut self, request_id: String, options: Options, kind: PendingKind, facts: Facts) -> Vec<Action> {
        if request_id.is_empty() {
            return vec![self.error(None, None, "invalid_configuration", "requestId is required", None)];
        }
        if self.pending.contains_key(&request_id) {
            return vec![self.error(Some(request_id), None, "invalid_configuration", "requestId is already in use", None)];
        }
        if let Err(message) = validate_options(&options) {
            return vec![self.error(Some(request_id), None, "invalid_configuration", &message, None)];
        }
        self.apply_facts(facts);
        if !self.foreground {
            return vec![self.error(
                Some(request_id),
                None,
                "provider_unavailable",
                "location provider is unavailable",
                Some("app is in the background".into()),
            )];
        }
        if let Some(code) = self.provider_block() {
            return vec![self.error(Some(request_id), None, code, provider_message(code), None)];
        }
        if !self.permission_allows(&options.accuracy) {
            if let Some(action) = self.permission_refusal(Some(request_id.clone()), None, &options.accuracy) {
                return vec![action];
            }
            let pending = Pending {
                kind,
                options: options.clone(),
                generation: self.bump(),
                phase: Phase::AwaitingPermission,
            };
            self.pending.insert(request_id.clone(), pending);
            return vec![Action::RequestPermission {
                request_id,
                precise: options.accuracy == "high",
            }];
        }
        let pending = Pending {
            kind,
            options,
            generation: self.bump(),
            phase: Phase::AwaitingFix,
        };
        let action = self.fix_action(&request_id, &pending);
        self.pending.insert(request_id, pending);
        vec![action]
    }

    fn start_tracking(&mut self, session_id: String, options: Options, facts: Facts) -> Vec<Action> {
        if session_id.is_empty() {
            return vec![self.error(None, None, "invalid_configuration", "sessionId is required", None)];
        }
        if let Err(message) = validate_options(&options) {
            return vec![self.error(None, Some(session_id), "invalid_configuration", &message, None)];
        }
        if let Some(current) = &self.tracking {
            if current.session_id == session_id {
                return Vec::new();
            }
            return vec![self.error(
                None,
                Some(session_id),
                "invalid_configuration",
                "a tracking session is already active",
                Some(current.session_id.clone()),
            )];
        }
        self.apply_facts(facts);
        if let Some(code) = self.provider_block() {
            return vec![self.error(None, Some(session_id), code, provider_message(code), None)];
        }
        if !self.permission_allows(&options.accuracy) {
            if let Some(action) = self.permission_refusal(None, Some(session_id.clone()), &options.accuracy) {
                return vec![action];
            }
        }
        let generation = self.bump();
        let allowed = self.permission_allows(&options.accuracy);
        let tracking = Tracking {
            session_id: session_id.clone(),
            generation,
            options: options.clone(),
            phase: if allowed { Phase::AwaitingFix } else { Phase::AwaitingPermission },
            started: allowed && self.foreground,
            last: None,
        };
        let mut actions = Vec::new();
        if !allowed {
            actions.push(Action::RequestPermission {
                request_id: session_id.clone(),
                precise: options.accuracy == "high",
            });
        } else if self.foreground {
            actions.push(start_action(&tracking));
        }
        self.tracking = Some(tracking);
        actions
    }

    fn stop_tracking(&mut self, session_id: Option<String>, reason: &str) -> Vec<Action> {
        let Some(tracking) = &self.tracking else {
            return Vec::new();
        };
        if session_id.as_ref().is_some_and(|id| id != &tracking.session_id) {
            return Vec::new();
        }
        let tracking = self.tracking.take().unwrap();
        let mut actions = Vec::new();
        if tracking.started {
            actions.push(Action::StopLocationUpdates {
                session_id: tracking.session_id.clone(),
                generation: tracking.generation,
            });
        }
        self.push_event(tracking_event(&tracking.session_id, reason));
        actions.push(Action::EmitBusinessEvent {
            kind: "tracking".into(),
            payload: json!({ "sessionId": tracking.session_id, "reason": reason }),
        });
        actions
    }

    fn update_config(&mut self, options: Options) -> Vec<Action> {
        if let Err(message) = validate_options(&options) {
            return vec![self.error(None, self.tracking.as_ref().map(|t| t.session_id.clone()), "invalid_configuration", &message, None)];
        }
        let Some(tracking) = self.tracking.as_mut() else {
            return vec![self.error(None, None, "invalid_configuration", "tracking is not active", None)];
        };
        tracking.options = options;
        if tracking.started && tracking.phase == Phase::AwaitingFix {
            vec![Action::UpdateLocationConfig {
                session_id: tracking.session_id.clone(),
                generation: tracking.generation,
                accuracy: tracking.options.accuracy.clone(),
                distance_interval: tracking.options.distance_interval,
                time_interval_ms: tracking.options.time_interval_ms,
            }]
        } else {
            Vec::new()
        }
    }

    fn cancel_request(&mut self, request_id: String) -> Vec<Action> {
        if self.pending.remove(&request_id).is_none() {
            return Vec::new();
        }
        vec![self.error(Some(request_id), None, "request_cancelled", "request cancelled", None)]
    }

    fn permission_changed(&mut self, request_id: Option<String>, status: &str, can_ask_again: bool, precise: bool) -> Vec<Action> {
        let permission = match status {
            "granted" => Permission::Granted { precise },
            "restricted" => Permission::Restricted,
            "denied" => Permission::Denied { can_ask_again },
            _ => {
                return vec![self.error(request_id, None, "internal", "unsupported permission status", Some(status.into()))];
            }
        };
        self.permission = permission;
        self.can_ask_again = can_ask_again;
        let mut actions = vec![self.permission_event(request_id.clone(), status, can_ask_again, precise)];
        if let Some(id) = request_id.clone() {
            if self.pending.get(&id).is_some_and(|pending| pending.kind == PendingKind::Permission) {
                self.pending.remove(&id);
            }
        }
        if !self.permission_granted() {
            let code = if matches!(permission, Permission::Restricted) {
                "permission_restricted"
            } else {
                "permission_denied"
            };
            let message = if code == "permission_restricted" {
                "location permission is restricted"
            } else {
                "location permission was denied"
            };
            let waiting: Vec<String> = self
                .pending
                .iter()
                .filter(|(_, pending)| pending.phase == Phase::AwaitingPermission)
                .map(|(id, _)| id.clone())
                .collect();
            for id in waiting {
                actions.push(self.error(Some(id), None, code, message, None));
            }
            if self.tracking.is_some() {
                let session = self.tracking.as_ref().map(|tracking| tracking.session_id.clone());
                actions.extend(self.halt_tracking());
                actions.push(self.error(None, session, code, message, None));
            }
            return actions;
        }
        let ready: Vec<String> = self
            .pending
            .iter()
            .filter(|(_, pending)| pending.phase == Phase::AwaitingPermission && pending.kind != PendingKind::Permission)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ready {
            if let Some(code) = self.provider_block() {
                actions.push(self.error(Some(id), None, code, provider_message(code), None));
                continue;
            }
            let accuracy = self.pending.get(&id).map(|pending| pending.options.accuracy.clone()).unwrap_or_default();
            if !self.permission_allows(&accuracy) {
                actions.push(self.error(
                    Some(id),
                    None,
                    "permission_denied",
                    "location permission was denied",
                    Some("precise location is required".into()),
                ));
                continue;
            }
            if let Some(pending) = self.pending.get_mut(&id) {
                pending.phase = Phase::AwaitingFix;
            }
            if let Some(pending) = self.pending.get(&id) {
                actions.push(self.fix_action(&id, pending));
            }
        }
        if let Some(tracking) = self.tracking.as_mut() {
            if tracking.phase == Phase::AwaitingPermission {
                tracking.phase = Phase::AwaitingFix;
                if self.foreground {
                    tracking.started = true;
                    actions.push(start_action(tracking));
                }
            }
        }
        actions
    }

    fn provider_changed(&mut self, status: &str) -> Vec<Action> {
        let provider = match status {
            "available" => Provider::Available,
            "disabled" => Provider::Disabled,
            "unavailable" => Provider::Unavailable,
            _ => {
                return vec![self.error(None, None, "internal", "unsupported provider status", Some(status.into()))];
            }
        };
        self.provider = provider;
        let mut actions = vec![self.provider_event(status)];
        if let Some(code) = self.provider_block() {
            let waiting: Vec<String> = self
                .pending
                .iter()
                .filter(|(_, pending)| pending.kind != PendingKind::Permission)
                .map(|(id, _)| id.clone())
                .collect();
            for id in waiting {
                actions.push(self.error(Some(id.clone()), None, code, provider_message(code), None));
                self.pending.remove(&id);
            }
            if self.tracking.is_some() {
                let session = self.tracking.as_ref().map(|tracking| tracking.session_id.clone());
                actions.extend(self.halt_tracking());
                actions.push(self.error(None, session, code, provider_message(code), None));
            }
        }
        actions
    }

    fn location_arrived(
        &mut self,
        request_id: Option<String>,
        session_id: Option<String>,
        generation: u64,
        location: Option<Value>,
        code: Option<String>,
        message: Option<String>,
    ) -> Vec<Action> {
        if let Some(id) = request_id.clone() {
            let Some(pending) = self.pending.get(&id) else {
                return Vec::new();
            };
            if pending.generation != generation {
                return Vec::new();
            }
            if let Some(code) = code {
                self.note_failure(&code);
                self.pending.remove(&id);
                let message = message.unwrap_or_else(|| code.clone());
                let mut actions = vec![self.error(Some(id), None, &code, &message, None)];
                if code == "location_services_disabled" {
                    actions.extend(self.halt_tracking());
                }
                return actions;
            }
            if pending.phase != Phase::AwaitingFix {
                return Vec::new();
            }
            let maximum_age_ms = pending.options.maximum_age_ms;
            let Some(raw) = location else {
                self.pending.remove(&id);
                return vec![self.error(Some(id), None, "location_unavailable", "location is unavailable", None)];
            };
            match parse_fix(&raw) {
                Ok(fix) => {
                    if self.stale(fix.timestamp, maximum_age_ms) {
                        self.pending.remove(&id);
                        return vec![self.error(Some(id), None, "location_unavailable", "location is unavailable", None)];
                    }
                    self.pending.remove(&id);
                self.push_event(location_event(Some(id.clone()), None, &fix));
                return vec![Action::EmitLocationResult {
                        request_id: Some(id),
                        session_id: None,
                        location: fix,
                    }];
                }
                Err(detail) => {
                    self.pending.remove(&id);
                    return vec![self.error(Some(id), None, "invalid_location", "location result failed validation", Some(detail))];
                }
            }
        }
        let Some(tracking) = &self.tracking else {
            return Vec::new();
        };
        if session_id.as_ref() != Some(&tracking.session_id) || tracking.generation != generation || !tracking.started {
            return Vec::new();
        }
        let session = tracking.session_id.clone();
        let maximum_age_ms = tracking.options.maximum_age_ms;
        let distance_interval = tracking.options.distance_interval;
        let time_interval_ms = tracking.options.time_interval_ms;
        let previous = tracking.last.clone();
        if let Some(code) = code {
            self.note_failure(&code);
            let message = message.unwrap_or_else(|| code.clone());
            if code == "invalid_location" || code == "timeout" {
                return vec![self.error(None, Some(session), &code, &message, None)];
            }
            let mut actions = self.halt_tracking();
            actions.push(self.error(None, Some(session), &code, &message, None));
            return actions;
        }
        let Some(raw) = location else {
            return vec![self.error(None, Some(session), "location_unavailable", "location is unavailable", None)];
        };
        match parse_fix(&raw) {
            Ok(fix) => {
                if self.stale(fix.timestamp, maximum_age_ms) {
                    return Vec::new();
                }
                if let Some(previous) = previous {
                    let too_close = distance_interval > 0.0 && meters_between(&previous, &fix) < distance_interval;
                    let too_soon = time_interval_ms > 0 && fix.timestamp.saturating_sub(previous.timestamp) < time_interval_ms;
                    if too_close || too_soon {
                        return Vec::new();
                    }
                }
                if let Some(tracking) = self.tracking.as_mut() {
                    tracking.last = Some(fix.clone());
                }
                self.push_event(location_event(None, Some(session.clone()), &fix));
                vec![Action::EmitLocationResult {
                    request_id: None,
                    session_id: Some(session),
                    location: fix,
                }]
            }
            Err(detail) => vec![self.error(None, Some(session), "invalid_location", "location result failed validation", Some(detail))],
        }
    }

    fn background(&mut self) -> Vec<Action> {
        self.foreground = false;
        let ids: Vec<String> = self.pending.keys().cloned().collect();
        let mut actions: Vec<Action> = ids
            .into_iter()
            .map(|id| {
                self.error(
                    Some(id),
                    None,
                    "provider_unavailable",
                    "location provider is unavailable",
                    Some("app is in the background".into()),
                )
            })
            .collect();
        if let Some(tracking) = self.tracking.as_mut() {
            if tracking.started {
                tracking.started = false;
                actions.push(Action::StopLocationUpdates {
                    session_id: tracking.session_id.clone(),
                    generation: tracking.generation,
                });
            }
        }
        actions
    }

    fn foreground(&mut self) -> Vec<Action> {
        self.foreground = true;
        if !self.permission_granted() || self.provider_block().is_some() {
            return Vec::new();
        }
        let Some(tracking) = self.tracking.as_mut() else {
            return Vec::new();
        };
        if tracking.phase != Phase::AwaitingFix || tracking.started {
            return Vec::new();
        }
        tracking.started = true;
        vec![start_action(tracking)]
    }

    fn fix_action(&self, request_id: &str, pending: &Pending) -> Action {
        match pending.kind {
            PendingKind::LastKnown => Action::GetLastKnownLocation {
                request_id: request_id.into(),
                generation: pending.generation,
            },
            _ => Action::GetCurrentLocation {
                request_id: request_id.into(),
                generation: pending.generation,
                accuracy: pending.options.accuracy.clone(),
                timeout_ms: pending.options.timeout_ms,
                maximum_age_ms: pending.options.maximum_age_ms,
            },
        }
    }

    fn permission_granted(&self) -> bool {
        matches!(self.permission, Permission::Granted { .. })
    }

    fn permission_allows(&self, accuracy: &str) -> bool {
        match self.permission {
            Permission::Granted { precise } => accuracy != "high" || precise,
            _ => false,
        }
    }

    fn permission_refusal(&mut self, request_id: Option<String>, session_id: Option<String>, accuracy: &str) -> Option<Action> {
        if let Permission::Restricted = self.permission {
            return Some(self.error(request_id, session_id, "permission_restricted", "location permission is restricted", None));
        }
        if matches!(self.permission, Permission::Denied { can_ask_again: false }) {
            return Some(self.error(request_id, session_id, "permission_denied", "location permission was denied", None));
        }
        if accuracy == "high" && matches!(self.permission, Permission::Granted { precise: false }) && !self.can_ask_again {
            return Some(self.error(
                request_id,
                session_id,
                "permission_denied",
                "location permission was denied",
                Some("precise location is required".into()),
            ));
        }
        None
    }

    fn stale(&self, timestamp: u64, maximum_age_ms: u64) -> bool {
        if maximum_age_ms == 0 || maximum_age_ms == u64::MAX || self.now_ms == 0 {
            return false;
        }
        timestamp < self.now_ms.saturating_sub(maximum_age_ms)
    }

    fn note_failure(&mut self, code: &str) {
        if code == "permission_denied" {
            self.permission = Permission::Denied { can_ask_again: true };
            self.can_ask_again = true;
        }
        if code == "location_services_disabled" {
            self.provider = Provider::Disabled;
        }
    }

    fn apply_facts(&mut self, facts: Facts) {
        if let Some(permission) = facts.permission {
            self.permission = permission;
        }
        if let Some(can_ask_again) = facts.can_ask_again {
            self.can_ask_again = can_ask_again;
        }
        if let Some(provider) = facts.provider {
            self.provider = provider;
        }
        if facts.now_ms > 0 {
            self.now_ms = facts.now_ms;
        }
    }

    fn provider_block(&self) -> Option<&'static str> {
        match self.provider {
            Provider::Disabled => Some("location_services_disabled"),
            Provider::Unavailable => Some("provider_unavailable"),
            Provider::Unknown | Provider::Available => None,
        }
    }

    fn halt_tracking(&mut self) -> Vec<Action> {
        let Some(tracking) = self.tracking.take() else {
            return Vec::new();
        };
        if tracking.started {
            vec![Action::StopLocationUpdates {
                session_id: tracking.session_id,
                generation: tracking.generation,
            }]
        } else {
            Vec::new()
        }
    }

    fn push_event(&mut self, event: Event) {
        if event.is_coalescable() {
            if let Some(last) = self.events.back_mut() {
                if last.is_coalescable() {
                    *last = event;
                    return;
                }
            }
        }
        while self.events.len() >= QUEUE_CAP {
            if let Some(index) = self.events.iter().position(Event::is_coalescable) {
                self.events.remove(index);
            } else if event.request_id.is_some() {
                break;
            } else {
                return;
            }
        }
        self.events.push_back(event);
    }

    fn bump(&mut self) -> u64 {
        self.generation = self.generation.saturating_add(1);
        self.generation
    }

    fn error(&mut self, request_id: Option<String>, session_id: Option<String>, code: &str, message: &str, detail: Option<String>) -> Action {
        if let Some(id) = request_id.as_ref() {
            self.pending.remove(id);
        }
        self.push_event(Event {
            kind: "error".into(),
            request_id: request_id.clone(),
            session_id: session_id.clone(),
            code: Some(code.into()),
            message: Some(message.into()),
            detail: detail.clone(),
            location: None,
            status: None,
            can_ask_again: None,
            precise: None,
            reason: None,
        });
        Action::EmitError {
            request_id,
            session_id,
            code: code.into(),
            message: message.into(),
            detail,
        }
    }

    fn permission_event(&mut self, request_id: Option<String>, status: &str, can_ask_again: bool, precise: bool) -> Action {
        self.push_event(Event {
            kind: "permission".into(),
            request_id: request_id.clone(),
            session_id: None,
            code: None,
            message: None,
            detail: None,
            location: None,
            status: Some(status.into()),
            can_ask_again: Some(can_ask_again),
            precise: Some(precise),
            reason: None,
        });
        Action::EmitBusinessEvent {
            kind: "permission".into(),
            payload: json!({
                "requestId": request_id,
                "status": status,
                "canAskAgain": can_ask_again,
                "precise": precise,
            }),
        }
    }

    fn provider_event(&mut self, status: &str) -> Action {
        self.push_event(Event {
            kind: "provider".into(),
            request_id: None,
            session_id: None,
            code: None,
            message: None,
            detail: None,
            location: None,
            status: Some(status.into()),
            can_ask_again: None,
            precise: None,
            reason: None,
        });
        Action::EmitBusinessEvent {
            kind: "provider".into(),
            payload: json!({ "status": status }),
        }
    }
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

fn start_action(tracking: &Tracking) -> Action {
    Action::StartLocationUpdates {
        session_id: tracking.session_id.clone(),
        generation: tracking.generation,
        accuracy: tracking.options.accuracy.clone(),
        distance_interval: tracking.options.distance_interval,
        time_interval_ms: tracking.options.time_interval_ms,
    }
}

fn tracking_event(session_id: &str, reason: &str) -> Event {
    Event {
        kind: "tracking".into(),
        request_id: None,
        session_id: Some(session_id.into()),
        code: None,
        message: None,
        detail: None,
        location: None,
        status: None,
        can_ask_again: None,
        precise: None,
        reason: Some(reason.into()),
    }
}

fn location_event(request_id: Option<String>, session_id: Option<String>, fix: &LocationFix) -> Event {
    Event {
        kind: "location".into(),
        request_id,
        session_id,
        code: None,
        message: None,
        detail: None,
        location: Some(fix.clone()),
        status: None,
        can_ask_again: None,
        precise: None,
        reason: None,
    }
}

fn default_options(one_shot: bool) -> Options {
    Options {
        accuracy: "balanced".into(),
        distance_interval: 0.0,
        time_interval_ms: 0,
        timeout_ms: if one_shot { 15_000 } else { 0 },
        maximum_age_ms: 0,
    }
}

fn validate_options(options: &Options) -> Result<(), String> {
    if !matches!(options.accuracy.as_str(), "high" | "balanced" | "low" | "lowest") {
        return Err("unsupported accuracy".into());
    }
    if !options.distance_interval.is_finite() || options.distance_interval < 0.0 {
        return Err("distanceInterval must be zero or greater".into());
    }
    Ok(())
}

fn provider_message(code: &str) -> &'static str {
    match code {
        "location_services_disabled" => "location services are disabled",
        "provider_unavailable" => "location provider is unavailable",
        _ => "location is unavailable",
    }
}

pub fn parse_fix(value: &Value) -> Result<LocationFix, String> {
    let latitude = value.get("latitude").and_then(Value::as_f64).ok_or("latitude is required")?;
    let longitude = value.get("longitude").and_then(Value::as_f64).ok_or("longitude is required")?;
    let accuracy = value.get("accuracy").and_then(Value::as_f64).ok_or("accuracy is required")?;
    let timestamp = value.get("timestamp").and_then(as_u64).ok_or("timestamp is required")?;
    if !latitude.is_finite() || !(-90.0..=90.0).contains(&latitude) {
        return Err("latitude is out of range".into());
    }
    if !longitude.is_finite() || !(-180.0..=180.0).contains(&longitude) {
        return Err("longitude is out of range".into());
    }
    if !accuracy.is_finite() || accuracy < 0.0 {
        return Err("accuracy is invalid".into());
    }
    if timestamp == 0 {
        return Err("timestamp is invalid".into());
    }
    let altitude = optional_f64(value, "altitude")?;
    let altitude_accuracy = optional_f64(value, "altitudeAccuracy")?;
    if altitude_accuracy.is_some_and(|meters| !meters.is_finite() || meters < 0.0) {
        return Err("altitudeAccuracy is invalid".into());
    }
    let speed = optional_f64(value, "speed")?;
    if speed.is_some_and(|meters| !meters.is_finite() || meters < 0.0) {
        return Err("speed is invalid".into());
    }
    let heading = optional_f64(value, "heading")?;
    if heading.is_some_and(|degrees| !degrees.is_finite() || !(0.0..360.0).contains(&degrees)) {
        return Err("heading is invalid".into());
    }
    let source = value.get("source").and_then(Value::as_str).map(str::to_string);
    Ok(LocationFix {
        latitude,
        longitude,
        accuracy,
        altitude,
        altitude_accuracy,
        speed,
        heading,
        timestamp,
        source,
    })
}

fn optional_f64(value: &Value, key: &str) -> Result<Option<f64>, String> {
    match value.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(number) => number.as_f64().filter(|n| n.is_finite()).map(Some).ok_or_else(|| format!("{key} is invalid")),
    }
}

fn as_u64(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| value.as_i64().filter(|n| *n >= 0).map(|n| n as u64))
}

pub(crate) fn parse_input(raw: &str) -> Result<Input, String> {
    let value: Value = serde_json::from_str(raw).map_err(|_| "malformed json".to_string())?;
    if let Some(protocol) = value.get("protocol").and_then(as_u64) {
        if protocol != PROTOCOL as u64 {
            return Err(format!("unsupported location protocol {protocol}"));
        }
    }
    let kind = value.get("kind").and_then(Value::as_str).ok_or("kind is required")?;
    let request_id = value.get("requestId").and_then(Value::as_str).unwrap_or("").to_string();
    let session_id = value.get("sessionId").and_then(Value::as_str).map(str::to_string);
    match kind {
        "initialize" => Ok(Input::Initialize),
        "reset" => Ok(Input::Reset),
        "request_permission" => Ok(Input::RequestPermission {
            request_id,
            facts: parse_facts(&value)?,
        }),
        "get_current_location" => Ok(Input::GetCurrentLocation {
            request_id,
            options: parse_options(&value, true)?,
            facts: parse_facts(&value)?,
        }),
        "get_last_known" => Ok(Input::GetLastKnown {
            request_id,
            facts: parse_facts(&value)?,
        }),
        "start_tracking" => Ok(Input::StartTracking {
            session_id: session_id.unwrap_or_default(),
            options: parse_options(&value, false)?,
            facts: parse_facts(&value)?,
        }),
        "stop_tracking" => Ok(Input::StopTracking { session_id }),
        "update_config" => Ok(Input::UpdateConfig { options: parse_options(&value, false)? }),
        "cancel_request" => Ok(Input::CancelRequest { request_id }),
        "permission_changed" => Ok(Input::PermissionChanged {
            request_id: if request_id.is_empty() { None } else { Some(request_id) },
            status: value.get("status").and_then(Value::as_str).unwrap_or("").to_string(),
            can_ask_again: value.get("canAskAgain").and_then(Value::as_bool).unwrap_or(true),
            precise: value.get("precise").and_then(Value::as_bool).unwrap_or(false),
        }),
        "provider_status_changed" => Ok(Input::ProviderStatusChanged {
            status: value.get("status").and_then(Value::as_str).unwrap_or("").to_string(),
        }),
        "location_received" => Ok(Input::LocationReceived {
            request_id: if request_id.is_empty() { None } else { Some(request_id) },
            session_id,
            generation: value.get("generation").and_then(as_u64).unwrap_or(0),
            location: value.get("location").cloned().unwrap_or(Value::Null),
            now_ms: value.get("nowMs").and_then(as_u64).unwrap_or(0),
        }),
        "location_failed" => Ok(Input::LocationFailed {
            request_id: if request_id.is_empty() { None } else { Some(request_id) },
            session_id,
            generation: value.get("generation").and_then(as_u64).unwrap_or(0),
            code: value.get("code").and_then(Value::as_str).unwrap_or("location_unavailable").to_string(),
            message: value.get("message").and_then(Value::as_str).unwrap_or("location failed").to_string(),
            now_ms: value.get("nowMs").and_then(as_u64).unwrap_or(0),
        }),
        "current_location_result" => Ok(Input::CurrentLocationResult {
            request_id,
            generation: value.get("generation").and_then(as_u64).unwrap_or(0),
            location: match value.get("location") {
                None | Some(Value::Null) => None,
                Some(location) => Some(location.clone()),
            },
            code: value.get("code").and_then(Value::as_str).map(str::to_string),
            message: value.get("message").and_then(Value::as_str).map(str::to_string),
            now_ms: value.get("nowMs").and_then(as_u64).unwrap_or(0),
        }),
        "background" => Ok(Input::Background),
        "foreground" => Ok(Input::Foreground),
        _ => Err(format!("unsupported kind {kind}")),
    }
}

fn parse_options(value: &Value, one_shot: bool) -> Result<Options, String> {
    let source = value.get("options").unwrap_or(value);
    let mut options = default_options(one_shot);
    if let Some(accuracy) = source.get("accuracy").and_then(Value::as_str) {
        options.accuracy = accuracy.to_string();
    }
    if let Some(distance) = source.get("distanceInterval").and_then(Value::as_f64) {
        options.distance_interval = distance;
    }
    if let Some(interval) = source.get("timeIntervalMs").and_then(as_u64) {
        options.time_interval_ms = interval;
    }
    if let Some(timeout) = source.get("timeoutMs").and_then(as_u64) {
        options.timeout_ms = timeout;
    }
    if let Some(age) = source.get("maximumAgeMs").and_then(as_u64) {
        options.maximum_age_ms = age;
    }
    validate_options(&options)?;
    Ok(options)
}

fn parse_facts(value: &Value) -> Result<Facts, String> {
    let mut facts = Facts { now_ms: value.get("nowMs").and_then(as_u64).unwrap_or(0), ..Facts::default() };
    if let Some(status) = value.get("provider").and_then(Value::as_str) {
        facts.provider = Some(match status {
            "available" => Provider::Available,
            "disabled" => Provider::Disabled,
            "unavailable" => Provider::Unavailable,
            "unknown" => Provider::Unknown,
            other => return Err(format!("unsupported provider status {other}")),
        });
    }
    if let Some(permission) = value.get("permission").filter(|item| !item.is_null()) {
        let status = permission.get("status").and_then(Value::as_str).unwrap_or("unknown");
        let can_ask_again = permission.get("canAskAgain").and_then(Value::as_bool).unwrap_or(true);
        let precise = permission.get("precise").and_then(Value::as_bool).unwrap_or(false);
        facts.can_ask_again = Some(can_ask_again);
        facts.permission = Some(match status {
            "granted" => Permission::Granted { precise },
            "denied" => Permission::Denied { can_ask_again },
            "restricted" => Permission::Restricted,
            "unknown" | "prompt" => Permission::Unknown,
            other => return Err(format!("unsupported permission status {other}")),
        });
    }
    Ok(facts)
}

impl Input {
    fn now_ms(&self) -> Option<u64> {
        match self {
            Input::RequestPermission { facts, .. }
            | Input::StartTracking { facts, .. }
            | Input::GetCurrentLocation { facts, .. }
            | Input::GetLastKnown { facts, .. } => Some(facts.now_ms),
            Input::LocationReceived { now_ms, .. }
            | Input::LocationFailed { now_ms, .. }
            | Input::CurrentLocationResult { now_ms, .. } => Some(*now_ms),
            _ => None,
        }
    }
}

fn meters_between(left: &LocationFix, right: &LocationFix) -> f64 {
    let earth = 6_371_000.0;
    let lat1 = left.latitude.to_radians();
    let lat2 = right.latitude.to_radians();
    let d_lat = (right.latitude - left.latitude).to_radians();
    let d_lon = (right.longitude - left.longitude).to_radians();
    let h = (d_lat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (d_lon / 2.0).sin().powi(2);
    2.0 * earth * h.sqrt().asin()
}

fn with_engine<T>(body: impl FnOnce(&mut Engine) -> T) -> T {
    static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);
    let mut slot = ENGINE.lock().unwrap_or_else(|error| error.into_inner());
    if slot.is_none() {
        *slot = Some(Engine::new());
    }
    let engine = slot.as_mut().expect("location engine");
    body(engine)
}

pub fn handle_json(input_json: &str) -> String {
    match parse_input(input_json) {
        Ok(input) => actions_json(&with_engine(|engine| engine.handle(input))),
        Err(message) => actions_json(&with_engine(|engine| {
            vec![engine.error(None, None, "internal", &message, None)]
        })),
    }
}

pub fn take_events_json() -> String {
    let events = with_engine(|engine| engine.take_events());
    let values: Vec<Value> = events.iter().filter_map(annotate).collect();
    serde_json::to_string(&values).unwrap_or_else(|_| "[]".into())
}

pub fn reset_json() -> String {
    actions_json(&with_engine(|engine| engine.reset()))
}

fn actions_json(actions: &[Action]) -> String {
    let values: Vec<Value> = actions.iter().filter_map(annotate).collect();
    serde_json::to_string(&values).unwrap_or_else(|_| "[]".into())
}

fn annotate<T: Serialize>(value: &T) -> Option<Value> {
    let mut encoded = serde_json::to_value(value).ok()?;
    if let Some(map) = encoded.as_object_mut() {
        map.insert("protocol".into(), json!(PROTOCOL));
    }
    Some(encoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> Engine {
        let mut engine = Engine::new();
        engine.handle(Input::Initialize);
        engine.permission = Permission::Granted { precise: true };
        engine.provider = Provider::Available;
        engine
    }

    fn fix(latitude: f64) -> Value {
        json!({
            "latitude": latitude,
            "longitude": 77.2,
            "accuracy": 5.0,
            "timestamp": 1_700_000_000_000u64
        })
    }

    fn codes(actions: &[Action]) -> Vec<String> {
        actions
            .iter()
            .filter_map(|action| match action {
                Action::EmitError { code, .. } => Some(code.clone()),
                Action::RequestPermission { .. } => Some("requestPermission".into()),
                Action::GetCurrentLocation { .. } => Some("getCurrentLocation".into()),
                Action::GetLastKnownLocation { .. } => Some("getLastKnownLocation".into()),
                Action::StartLocationUpdates { .. } => Some("startLocationUpdates".into()),
                Action::StopLocationUpdates { .. } => Some("stopLocationUpdates".into()),
                Action::UpdateLocationConfig { .. } => Some("updateLocationConfig".into()),
                Action::EmitLocationResult { .. } => Some("emitLocationResult".into()),
                Action::EmitBusinessEvent { kind, .. } => Some(kind.clone()),
            })
            .collect()
    }

    #[test]
    fn permission_action_uses_camel_case_fields() {
        let json = serde_json::to_value(Action::RequestPermission {
            request_id: "p1".into(),
            precise: true,
        })
        .unwrap();
        assert_eq!(json["op"], "requestPermission");
        assert_eq!(json["requestId"], "p1");
        assert_eq!(json["precise"], true);
    }

    #[test]
    fn initialize_is_required() {
        let mut engine = Engine::new();
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        assert_eq!(codes(&actions), vec!["internal"]);
        assert!(engine.handle(Input::Initialize).is_empty());
    }

    #[test]
    fn permission_request_then_grant() {
        let mut engine = Engine::new();
        engine.handle(Input::Initialize);
        let actions = engine.handle(Input::RequestPermission { request_id: "p1".into(), facts: Facts::default() });
        assert_eq!(codes(&actions), vec!["requestPermission"]);
        let granted = engine.handle(Input::PermissionChanged {
            request_id: Some("p1".into()),
            status: "granted".into(),
            can_ask_again: true,
            precise: true,
        });
        assert_eq!(codes(&granted), vec!["permission"]);
        let events = engine.take_events();
        assert_eq!(events.last().unwrap().status.as_deref(), Some("granted"));
    }

    #[test]
    fn permission_denied_fails_a_waiting_fix() {
        let mut engine = Engine::new();
        engine.handle(Input::Initialize);
        engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let actions = engine.handle(Input::PermissionChanged {
            request_id: Some("r1".into()),
            status: "denied".into(),
            can_ask_again: false,
            precise: false,
        });
        assert!(codes(&actions).contains(&"permission_denied".into()));
        assert!(engine.pending.is_empty());
    }

    #[test]
    fn provider_unavailable_rejects_a_new_request() {
        let mut engine = engine();
        engine.provider = Provider::Unavailable;
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        assert_eq!(codes(&actions), vec!["provider_unavailable"]);
    }

    #[test]
    fn current_location_correlates_two_request_ids() {
        let mut engine = engine();
        let first = engine.handle(Input::GetCurrentLocation {
            request_id: "a".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let second = engine.handle(Input::GetCurrentLocation {
            request_id: "b".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let Action::GetCurrentLocation { generation: first_gen, .. } = &first[0] else { panic!("first") };
        let Action::GetCurrentLocation { generation: second_gen, .. } = &second[0] else { panic!("second") };
        engine.handle(Input::CurrentLocationResult {
            request_id: "b".into(),
            generation: *second_gen,
            location: Some(fix(2.0)),
            code: None,
            message: None,
            now_ms: 0,
        });
        engine.handle(Input::CurrentLocationResult {
            request_id: "a".into(),
            generation: *first_gen,
            location: Some(fix(1.0)),
            code: None,
            message: None,
            now_ms: 0,
        });
        let events = engine.take_events();
        let locations: Vec<_> = events.iter().filter(|event| event.kind == "location").collect();
        assert_eq!(locations[0].request_id.as_deref(), Some("b"));
        assert_eq!(locations[1].request_id.as_deref(), Some("a"));
        assert_eq!(locations[0].location.as_ref().unwrap().latitude, 2.0);
        assert!(engine.pending.is_empty());
    }

    #[test]
    fn invalid_coordinates_and_accuracy_are_rejected() {
        let mut engine = engine();
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let Action::GetCurrentLocation { generation, .. } = actions[0] else { panic!("action") };
        let bad = engine.handle(Input::CurrentLocationResult {
            request_id: "r1".into(),
            generation,
            location: Some(json!({"latitude": 95.0, "longitude": 0.0, "accuracy": 1.0, "timestamp": 10})),
            code: None,
            message: None,
            now_ms: 0,
        });
        assert_eq!(codes(&bad), vec!["invalid_location"]);
        let again = engine.handle(Input::GetCurrentLocation {
            request_id: "r2".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let Action::GetCurrentLocation { generation, .. } = again[0] else { panic!("action") };
        let accuracy = engine.handle(Input::CurrentLocationResult {
            request_id: "r2".into(),
            generation,
            location: Some(json!({"latitude": 1.0, "longitude": 1.0, "accuracy": -1.0, "timestamp": 10})),
            code: None,
            message: None,
            now_ms: 0,
        });
        assert_eq!(codes(&accuracy), vec!["invalid_location"]);
    }

    #[test]
    fn missing_optional_measurements_stay_absent() {
        let parsed = parse_fix(&fix(12.0)).unwrap();
        assert_eq!(parsed.altitude, None);
        assert_eq!(parsed.speed, None);
        assert_eq!(parsed.heading, None);
    }

    #[test]
    fn tracking_start_stop_and_repeat() {
        let mut engine = engine();
        let start = engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: Options {
                accuracy: "balanced".into(),
                distance_interval: 10.0,
                time_interval_ms: 0,
                timeout_ms: 0,
            maximum_age_ms: 0,
            },
            facts: Facts::default(),
        });
        assert_eq!(codes(&start), vec!["startLocationUpdates"]);
        let repeat = engine.handle(Input::StartTracking {
            session_id: "s2".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        assert_eq!(codes(&repeat), vec!["invalid_configuration"]);
        let same = engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        assert!(same.is_empty());
        let stop = engine.handle(Input::StopTracking { session_id: Some("s1".into()) });
        assert_eq!(codes(&stop), vec!["stopLocationUpdates", "tracking"]);
        assert!(engine.handle(Input::StopTracking { session_id: Some("s1".into()) }).is_empty());
    }

    #[test]
    fn config_update_reaches_the_host_only_while_tracking() {
        let mut engine = engine();
        assert_eq!(
            codes(&engine.handle(Input::UpdateConfig { options: default_options(false) })),
            vec!["invalid_configuration"]
        );
        engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        let updated = engine.handle(Input::UpdateConfig {
            options: Options {
                accuracy: "high".into(),
                distance_interval: 25.0,
                time_interval_ms: 1000,
                timeout_ms: 0,
            maximum_age_ms: 0,
            },
        });
        assert_eq!(codes(&updated), vec!["updateLocationConfig"]);
    }

    #[test]
    fn stale_generation_is_ignored() {
        let mut engine = engine();
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let Action::GetCurrentLocation { generation, .. } = actions[0] else { panic!("action") };
        assert!(engine
            .handle(Input::CurrentLocationResult {
                request_id: "r1".into(),
                generation: generation - 1,
                location: Some(fix(1.0)),
                code: None,
                message: None,
            now_ms: 0,
            })
            .is_empty());
        assert!(engine.pending.contains_key("r1"));
        assert!(engine.take_events().is_empty());
    }

    #[test]
    fn stale_session_callback_is_ignored() {
        let mut engine = engine();
        let start = engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        let Action::StartLocationUpdates { generation, .. } = start[0] else { panic!("start") };
        assert!(engine
            .handle(Input::LocationReceived {
                request_id: None,
                session_id: Some("other".into()),
                generation,
                location: fix(1.0),
                now_ms: 0,
            })
            .is_empty());
        assert!(engine.take_events().is_empty());
    }

    #[test]
    fn location_updates_coalesce_and_terminal_events_stay() {
        let mut engine = engine();
        let start = engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        let Action::StartLocationUpdates { generation, .. } = start[0] else { panic!("start") };
        for index in 0..10 {
            engine.handle(Input::LocationReceived {
                request_id: None,
                session_id: Some("s1".into()),
                generation,
                location: fix(index as f64),
                now_ms: 0,
            });
        }
        let updates: Vec<_> = engine.take_events();
        assert_eq!(updates.len(), 1);
        assert_eq!(updates[0].location.as_ref().unwrap().latitude, 9.0);

        for index in 0..QUEUE_CAP {
            engine.error(Some(format!("e{index}")), None, "timeout", "timed out", None);
        }
        engine.handle(Input::LocationReceived {
            request_id: None,
            session_id: Some("s1".into()),
            generation,
            location: fix(4.0),
            now_ms: 0,
        });
        let full = engine.take_events();
        assert!(full.iter().all(|event| event.kind == "error"));
        assert_eq!(full.len(), QUEUE_CAP);

        engine.error(None, Some("s1".into()), "provider_unavailable", "gone", None);
        for _ in 0..QUEUE_CAP {
            engine.events.push_back(location_event(None, Some("s1".into()), &parse_fix(&fix(1.0)).unwrap()));
        }
        engine.error(None, Some("s1".into()), "location_services_disabled", "off", None);
        assert_eq!(engine.events.back().unwrap().code.as_deref(), Some("location_services_disabled"));
        assert!(engine.events.iter().any(|event| event.kind == "error"));
    }

    #[test]
    fn request_completions_stay_when_the_queue_is_full() {
        let mut engine = engine();
        for index in 0..QUEUE_CAP {
            engine.error(Some(format!("e{index}")), None, "timeout", "timed out", None);
        }
        engine.error(Some("extra".into()), None, "timeout", "timed out", None);
        assert!(engine.events.iter().any(|event| event.request_id.as_deref() == Some("extra")));
        assert!(engine.events.len() > QUEUE_CAP);
    }

    #[test]
    fn queue_drain_and_reset_cancel_work() {
        let mut engine = engine();
        engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        let actions = engine.reset();
        assert!(codes(&actions).contains(&"request_cancelled".into()));
        let events = engine.take_events();
        assert_eq!(events[0].code.as_deref(), Some("request_cancelled"));
        assert!(engine.take_events().is_empty());
        assert!(!engine.initialized);
    }

    #[test]
    fn background_fails_one_shots() {
        let mut engine = engine();
        engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        assert!(codes(&engine.handle(Input::Background)).contains(&"provider_unavailable".to_string()));
        let again = engine.handle(Input::GetCurrentLocation {
            request_id: "r2".into(),
            options: default_options(true),
            facts: Facts::default(),
        });
        assert_eq!(codes(&again), vec!["provider_unavailable"]);
    }

    #[test]
    fn snapshot_clears_a_disabled_provider() {
        let mut engine = engine();
        engine.provider = Provider::Disabled;
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: default_options(true),
            facts: Facts {
                permission: Some(Permission::Granted { precise: true }),
                can_ask_again: Some(true),
                provider: Some(Provider::Available),
                now_ms: 0,
            },
        });
        assert_eq!(codes(&actions), vec!["getCurrentLocation"]);
    }

    #[test]
    fn background_pauses_and_foreground_resumes() {
        let mut engine = engine();
        engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: default_options(false),
            facts: Facts::default(),
        });
        assert_eq!(codes(&engine.handle(Input::Background)), vec!["stopLocationUpdates"]);
        assert_eq!(codes(&engine.handle(Input::Foreground)), vec!["startLocationUpdates"]);
    }

    #[test]
    fn malformed_json_does_not_panic() {
        let _ = reset_json();
        let actions = handle_json("{");
        assert!(actions.contains("internal"));
        assert!(actions.contains("malformed json"));
        let events = take_events_json();
        assert!(events.contains("malformed json"));
        let unsupported = handle_json(r#"{"kind":"nope"}"#);
        assert!(unsupported.contains("unsupported kind"));
        let _ = reset_json();
        let _ = take_events_json();
    }

    #[test]
    fn negative_distance_is_invalid_configuration() {
        let mut engine = engine();
        let actions = engine.handle(Input::StartTracking {
            session_id: "s1".into(),
            options: Options {
                accuracy: "high".into(),
                distance_interval: -1.0,
                time_interval_ms: 0,
                timeout_ms: 0,
            maximum_age_ms: 0,
            },
            facts: Facts::default(),
        });
        assert_eq!(codes(&actions), vec!["invalid_configuration"]);
    }

    #[test]
    fn approximate_high_asks_and_a_permanent_refusal_keeps_the_grant() {
        let mut engine = engine();
        engine.permission = Permission::Granted { precise: false };
        engine.can_ask_again = true;
        let high = Options {
            accuracy: "high".into(),
            distance_interval: 0.0,
            time_interval_ms: 0,
            timeout_ms: 1000,
            maximum_age_ms: 0,
        };
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options: high.clone(),
            facts: Facts::default(),
        });
        let Action::RequestPermission { precise, .. } = &actions[0] else { panic!("ask") };
        assert!(*precise);
        engine.can_ask_again = false;
        let refused = engine.handle(Input::GetCurrentLocation {
            request_id: "r2".into(),
            options: high,
            facts: Facts::default(),
        });
        assert_eq!(codes(&refused), vec!["permission_denied"]);
        assert!(matches!(engine.permission, Permission::Granted { precise: false }));
    }

    #[test]
    fn a_fix_older_than_the_maximum_age_is_unavailable() {
        let mut engine = engine();
        let mut options = default_options(true);
        options.maximum_age_ms = 1_000;
        let actions = engine.handle(Input::GetCurrentLocation {
            request_id: "r1".into(),
            options,
            facts: Facts { now_ms: 1_700_000_010_000, ..Facts::default() },
        });
        let Action::GetCurrentLocation { generation, .. } = actions[0] else { panic!("action") };
        let stale = engine.handle(Input::CurrentLocationResult {
            request_id: "r1".into(),
            generation,
            location: Some(fix(1.0)),
            code: None,
            message: None,
            now_ms: 1_700_000_010_000,
        });
        assert_eq!(codes(&stale), vec!["location_unavailable"]);
    }
}
