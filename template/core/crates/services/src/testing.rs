
use std::sync::Arc;

pub use super::plugin::{clear_mock_plugins, err_envelope, install_mock_plugin, ok_envelope};
use super::{
    install_runtime, BoxFuture, HostHttp, InMemoryHostStorage, RawHttpRequest, RawHttpResponse,
    SdkConfig,
};

struct MockHttp<F> {
    handler: F,
}

impl<F> HostHttp for MockHttp<F>
where
    F: Fn(RawHttpRequest) -> Result<RawHttpResponse, String> + Send + Sync + 'static,
{
    fn execute(&self, request: RawHttpRequest) -> BoxFuture<'_, Result<RawHttpResponse, String>> {
        let res = (self.handler)(request);
        Box::pin(async move { res })
    }
}

/// Resets the SDK runtime with fresh in-memory storage and a synchronous mock HTTP responder.
pub fn install_mock_http<F>(base_url: &str, handler: F)
where
    F: Fn(RawHttpRequest) -> Result<RawHttpResponse, String> + Send + Sync + 'static,
{
    install_runtime(
        SdkConfig {
            environment: "test".into(),
            api_base_url: Some(base_url.into()),
            ws_url: None,
            realtime_enabled: false,
        },
        Some(Arc::new(MockHttp { handler })),
        Some(Arc::new(InMemoryHostStorage::new())),
    );
    super::config::set_auth_token(None);
}

/// Resets storage to a fresh empty in-memory map.
pub fn reset_storage() {
    let mut guard = super::state().write().unwrap();
    guard.storage = Arc::new(InMemoryHostStorage::new());
    guard.auth_token = None;
}

/// Minimal single-thread future runner so `#[test]` functions in `logic/` can test `async fn`s without extra dev-dependencies.
pub fn block_on<F: std::future::Future>(future: F) -> F::Output {
    use std::pin::pin;
    use std::task::{Context, Poll, RawWaker, RawWakerVTable, Waker};

    fn noop_raw_waker() -> RawWaker {
        fn no_op(_: *const ()) {}
        fn clone(_: *const ()) -> RawWaker {
            noop_raw_waker()
        }
        static VTABLE: RawWakerVTable = RawWakerVTable::new(clone, no_op, no_op, no_op);
        RawWaker::new(std::ptr::null(), &VTABLE)
    }

    let waker = unsafe { Waker::from_raw(noop_raw_waker()) };
    let mut cx = Context::from_waker(&waker);
    let mut future = pin!(future);
    loop {
        match future.as_mut().poll(&mut cx) {
            Poll::Ready(val) => return val,
            Poll::Pending => std::thread::yield_now(),
        }
    }
}
