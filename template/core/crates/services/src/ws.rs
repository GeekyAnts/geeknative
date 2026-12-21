
//! Realtime WebSocket protocol. The host only opens a socket and delivers text frames.
//! This module decides when to connect, authenticate, resume, ping, and back off.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Debug, PartialEq)]
pub struct Policy {
    pub heartbeat_ms: u64,
    pub initial_ms: u64,
    pub max_ms: u64,
    pub factor: u64,
}

impl Default for Policy {
    fn default() -> Self {
        Self {
            heartbeat_ms: 15_000,
            initial_ms: 500,
            max_ms: 30_000,
            factor: 2,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Session {
    pub enabled: bool,
    pub url: String,
    pub token: Option<String>,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            enabled: false,
            url: String::new(),
            token: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Input {
    Start,
    Stop,
    Background,
    Foreground,
    Opened,
    Closed,
    Text(String),
    Tick,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Action {
    Connect { url: String },
    Send { text: String },
    Close,
    Wait { until_ms: u64 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AppEvent {
    pub kind: String,
    pub id: Option<String>,
    pub payload: Value,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Phase {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting,
}

pub struct Engine {
    policy: Policy,
    session: Session,
    phase: Phase,
    attempt: u32,
    last_id: Option<String>,
    /// `stop` and `background` both pause reconnects. Only `stop` forgets `last_id`.
    held: bool,
    awaiting_pong: bool,
    deadline_ms: Option<u64>,
    /// 0 to 1. 0.5 makes the jitter term zero, which tests rely on.
    unit: f64,
    events: Vec<AppEvent>,
}

impl Engine {
    pub fn new(policy: Policy) -> Self {
        Self {
            policy,
            session: Session::default(),
            phase: Phase::Disconnected,
            attempt: 0,
            last_id: None,
            held: false,
            awaiting_pong: false,
            deadline_ms: None,
            unit: 0.5,
            events: Vec::new(),
        }
    }

    pub fn set_session(&mut self, session: Session) {
        self.session = session;
    }

    pub fn set_unit(&mut self, unit: f64) {
        self.unit = unit.clamp(0.0, 1.0);
    }

    pub fn take_events(&mut self) -> Vec<AppEvent> {
        std::mem::take(&mut self.events)
    }

    pub fn handle(&mut self, input: Input, now_ms: u64) -> Vec<Action> {
        match input {
            Input::Start => self.start(),
            Input::Stop => self.hold(true),
            Input::Background => self.hold(false),
            Input::Foreground => {
                if self.phase == Phase::Disconnected {
                    self.start()
                } else {
                    Vec::new()
                }
            }
            Input::Opened => self.opened(now_ms),
            Input::Closed => self.closed(now_ms),
            Input::Text(text) => self.text(&text),
            Input::Tick => self.tick(now_ms),
        }
    }

    fn start(&mut self) -> Vec<Action> {
        if !self.session.enabled || self.session.url.is_empty() {
            return Vec::new();
        }
        if self.phase != Phase::Disconnected {
            return Vec::new();
        }
        self.held = false;
        self.phase = Phase::Connecting;
        vec![Action::Connect {
            url: self.session.url.clone(),
        }]
    }

    fn hold(&mut self, forget_resume: bool) -> Vec<Action> {
        self.held = true;
        if forget_resume {
            self.last_id = None;
        }
        self.phase = Phase::Disconnected;
        self.awaiting_pong = false;
        self.deadline_ms = None;
        self.attempt = 0;
        vec![Action::Close, Action::Wait { until_ms: 0 }]
    }

    fn opened(&mut self, now_ms: u64) -> Vec<Action> {
        if self.phase != Phase::Connecting {
            return Vec::new();
        }
        self.phase = Phase::Connected;
        self.attempt = 0;
        self.awaiting_pong = false;
        let until = now_ms.saturating_add(self.policy.heartbeat_ms);
        self.deadline_ms = Some(until);
        let mut actions = Vec::new();
        if let Some(token) = self.session.token.clone().filter(|token| !token.is_empty()) {
            actions.push(Action::Send {
                text: json!({ "type": "auth", "token": token }).to_string(),
            });
        }
        if let Some(last_id) = self.last_id.clone() {
            actions.push(Action::Send {
                text: json!({ "type": "resume", "lastId": last_id }).to_string(),
            });
        }
        actions.push(Action::Wait { until_ms: until });
        actions
    }

    fn closed(&mut self, now_ms: u64) -> Vec<Action> {
        self.awaiting_pong = false;
        if self.held || !self.session.enabled {
            self.phase = Phase::Disconnected;
            self.deadline_ms = None;
            return vec![Action::Wait { until_ms: 0 }];
        }
        self.phase = Phase::Reconnecting;
        let wait = self.backoff();
        self.attempt = self.attempt.saturating_add(1);
        let until = now_ms.saturating_add(wait);
        self.deadline_ms = Some(until);
        vec![Action::Wait { until_ms: until }]
    }

    fn tick(&mut self, now_ms: u64) -> Vec<Action> {
        let Some(deadline) = self.deadline_ms else {
            return Vec::new();
        };
        if now_ms < deadline {
            return Vec::new();
        }
        match self.phase {
            Phase::Connected => {
                if self.awaiting_pong {
                    self.awaiting_pong = false;
                    self.deadline_ms = None;
                    return vec![Action::Close];
                }
                self.awaiting_pong = true;
                let until = now_ms.saturating_add(self.policy.heartbeat_ms);
                self.deadline_ms = Some(until);
                vec![
                    Action::Send {
                        text: json!({ "type": "ping" }).to_string(),
                    },
                    Action::Wait { until_ms: until },
                ]
            }
            Phase::Reconnecting => {
                self.phase = Phase::Connecting;
                self.deadline_ms = None;
                vec![Action::Connect {
                    url: self.session.url.clone(),
                }]
            }
            Phase::Disconnected | Phase::Connecting => Vec::new(),
        }
    }

    fn text(&mut self, raw: &str) -> Vec<Action> {
        let Ok(value) = serde_json::from_str::<Value>(raw) else {
            return Vec::new();
        };
        let Some(kind) = value.get("type").and_then(Value::as_str) else {
            return Vec::new();
        };
        match kind {
            "pong" => {
                self.awaiting_pong = false;
                Vec::new()
            }
            "ping" | "auth" | "resume" => Vec::new(),
            "error" => {
                if value.get("code").and_then(Value::as_str) == Some("unauthorized") {
                    vec![Action::Close]
                } else {
                    Vec::new()
                }
            }
            _ => {
                let id = value.get("id").and_then(Value::as_str).map(str::to_string);
                if let Some(id) = id.clone() {
                    self.last_id = Some(id);
                }
                self.events.push(AppEvent {
                    kind: kind.to_string(),
                    id,
                    payload: value,
                });
                Vec::new()
            }
        }
    }

    fn backoff(&self) -> u64 {
        let mut delay = self.policy.initial_ms;
        for _ in 0..self.attempt {
            if delay >= self.policy.max_ms {
                break;
            }
            delay = delay.saturating_mul(self.policy.factor.max(1)).min(self.policy.max_ms);
        }
        let base = delay.min(self.policy.max_ms) as f64;
        let jitter = base * 0.25;
        (base - jitter + self.unit * jitter * 2.0).round().max(0.0) as u64
    }
}

pub fn parse_input(raw: &str) -> Option<Input> {
    let value: Value = serde_json::from_str(raw).ok()?;
    match value.get("kind").and_then(Value::as_str)? {
        "start" => Some(Input::Start),
        "stop" => Some(Input::Stop),
        "background" => Some(Input::Background),
        "foreground" => Some(Input::Foreground),
        "opened" => Some(Input::Opened),
        "closed" => Some(Input::Closed),
        "tick" => Some(Input::Tick),
        "text" => Some(Input::Text(
            value.get("text").and_then(Value::as_str)?.to_string(),
        )),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn live() -> Engine {
        let mut engine = Engine::new(Policy::default());
        engine.set_session(Session {
            enabled: true,
            url: "wss://example.test/rt".into(),
            token: Some("sekret".into()),
        });
        engine
    }

    #[test]
    fn stays_idle_until_realtime_is_enabled() {
        let mut engine = Engine::new(Policy::default());
        assert!(engine.handle(Input::Start, 0).is_empty());
    }

    #[test]
    fn handshake_sends_auth_then_resume_and_remembers_events() {
        let mut engine = live();
        engine.last_id = Some("m1".into());
        let start = engine.handle(Input::Start, 0);
        assert_eq!(
            start,
            vec![Action::Connect {
                url: "wss://example.test/rt".into()
            }]
        );
        let opened = engine.handle(Input::Opened, 10);
        assert_eq!(
            opened[0],
            Action::Send {
                text: r#"{"token":"sekret","type":"auth"}"#.into()
            }
        );
        assert_eq!(
            opened[1],
            Action::Send {
                text: r#"{"lastId":"m1","type":"resume"}"#.into()
            }
        );
        assert!(engine
            .handle(
                Input::Text(r#"{"type":"message","id":"m2","text":"hi"}"#.into()),
                20
            )
            .is_empty());
        let events = engine.take_events();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, "message");
        assert_eq!(events[0].id.as_deref(), Some("m2"));
        assert_eq!(engine.last_id.as_deref(), Some("m2"));
    }

    #[test]
    fn missed_pong_closes_and_the_next_open_resumes() {
        let mut engine = live();
        engine.handle(Input::Start, 0);
        engine.handle(Input::Opened, 0);
        let ping = engine.handle(Input::Tick, 15_000);
        assert_eq!(
            ping[0],
            Action::Send {
                text: r#"{"type":"ping"}"#.into()
            }
        );
        assert_eq!(engine.handle(Input::Tick, 30_000), vec![Action::Close]);
        let wait = engine.handle(Input::Closed, 30_000);
        assert_eq!(wait, vec![Action::Wait { until_ms: 30_500 }]);
        assert_eq!(
            engine.handle(Input::Tick, 30_500),
            vec![Action::Connect {
                url: "wss://example.test/rt".into()
            }]
        );
    }

    #[test]
    fn stop_forgets_the_resume_id_and_background_keeps_it() {
        let mut engine = live();
        engine.handle(Input::Start, 0);
        engine.handle(Input::Opened, 0);
        engine.handle(Input::Text(r#"{"type":"message","id":"m9"}"#.into()), 1);
        engine.handle(Input::Background, 2);
        assert_eq!(engine.last_id.as_deref(), Some("m9"));
        engine.handle(Input::Stop, 3);
        assert_eq!(engine.last_id, None);
        assert!(engine.handle(Input::Tick, 100_000).is_empty());
    }
}


use std::sync::Mutex;

use super::state;

fn with_engine<T>(body: impl FnOnce(&mut Engine) -> T) -> T {
    static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);
    let mut slot = ENGINE.lock().unwrap();
    if slot.is_none() {
        *slot = Some(Engine::new(Policy::default()));
    }
    let engine = slot.as_mut().unwrap();
    let snapshot = state().read().unwrap();
    engine.set_session(Session {
        enabled: snapshot.config.realtime_enabled,
        url: snapshot.config.ws_url.clone().unwrap_or_default(),
        token: snapshot.auth_token.clone(),
    });
    drop(snapshot);
    body(engine)
}

/// Hosts pass one JSON event and apply the returned JSON actions.
/// Event: {"kind":"start"|"stop"|"background"|"foreground"|"opened"|"closed"|"tick"}
/// or {"kind":"text","text":"<frame>"}.
/// Action: {"op":"connect","url"} | {"op":"send","text"} | {"op":"close"} | {"op":"wait","untilMs"}.
/// `untilMs` of 0 cancels the host timer.
pub fn handle_json(event_json: &str, now_ms: u64) -> String {
    let Some(input) = parse_input(event_json) else {
        return "[]".into();
    };
    let actions = with_engine(|engine| engine.handle(input, now_ms));
    serde_json::to_string(&actions).unwrap_or_else(|_| "[]".into())
}

/// Events decoded since the last call, as JSON objects `{kind,id,payload}`.
pub fn take_events_json() -> String {
    let events = with_engine(|engine| engine.take_events());
    serde_json::to_string(&events).unwrap_or_else(|_| "[]".into())
}
