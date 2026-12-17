
use serde::de::DeserializeOwned;
use serde::Serialize;

use super::{report_at, state, SdkError};

async fn read_raw(key: String) -> Result<Option<String>, SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver.get(key).await.map_err(|reason| SdkError::Storage { reason })
}

async fn write_raw(key: String, value: String) -> Result<(), SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver
        .set(key, value)
        .await
        .map_err(|reason| SdkError::Storage { reason })
}

fn note<T>(site: (&'static str, u32, u32), result: Result<T, SdkError>) -> Result<T, SdkError> {
    if let Err(err) = &result {
        report_at(site, err);
    }
    result
}

#[track_caller]
pub fn get(key: &str) -> impl std::future::Future<Output = Result<Option<String>, SdkError>> + Send {
    let site = super::here();
    let key = key.to_string();
    async move { note(site, read_raw(key).await) }
}

#[track_caller]
pub fn set(key: &str, value: &str) -> impl std::future::Future<Output = Result<(), SdkError>> + Send {
    let site = super::here();
    let key = key.to_string();
    let value = value.to_string();
    async move { note(site, write_raw(key, value).await) }
}

#[track_caller]
pub fn remove(key: &str) -> impl std::future::Future<Output = Result<(), SdkError>> + Send {
    let site = super::here();
    let key = key.to_string();
    async move {
        let driver = state().read().unwrap().storage.clone();
        note(
            site,
            driver.remove(key).await.map_err(|reason| SdkError::Storage { reason }),
        )
    }
}

#[track_caller]
pub fn clear() -> impl std::future::Future<Output = Result<(), SdkError>> + Send {
    let site = super::here();
    async move {
        let driver = state().read().unwrap().storage.clone();
        note(site, driver.clear().await.map_err(|reason| SdkError::Storage { reason }))
    }
}

#[track_caller]
pub fn get_json<T: DeserializeOwned + Send>(key: &str) -> impl std::future::Future<Output = Result<Option<T>, SdkError>> + Send {
    let site = super::here();
    let key = key.to_string();
    async move {
        let raw = match read_raw(key).await {
            Ok(raw) => raw,
            Err(err) => {
                report_at(site, &err);
                return Err(err);
            }
        };
        let Some(raw) = raw else {
            return Ok(None);
        };
        note(
            site,
            serde_json::from_str::<T>(&raw).map(Some).map_err(|err| SdkError::Json {
                reason: err.to_string(),
            }),
        )
    }
}

#[track_caller]
pub fn set_json<T: Serialize + ?Sized>(key: &str, value: &T) -> impl std::future::Future<Output = Result<(), SdkError>> + Send {
    let site = super::here();
    let key = key.to_string();
    let encoded = serde_json::to_string(value).map_err(|err| SdkError::Json {
        reason: err.to_string(),
    });
    async move {
        let encoded = match encoded {
            Ok(encoded) => encoded,
            Err(err) => {
                report_at(site, &err);
                return Err(err);
            }
        };
        note(site, write_raw(key, encoded).await)
    }
}
