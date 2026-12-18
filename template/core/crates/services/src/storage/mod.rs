
use serde::de::DeserializeOwned;
use serde::Serialize;

use super::{state, SdkError};

pub async fn get(key: &str) -> Result<Option<String>, SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver
        .get(key.to_string())
        .await
        .map_err(|reason| SdkError::Storage { reason })
}

pub async fn set(key: &str, value: &str) -> Result<(), SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver
        .set(key.to_string(), value.to_string())
        .await
        .map_err(|reason| SdkError::Storage { reason })
}

pub async fn remove(key: &str) -> Result<(), SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver
        .remove(key.to_string())
        .await
        .map_err(|reason| SdkError::Storage { reason })
}

pub async fn clear() -> Result<(), SdkError> {
    let driver = state().read().unwrap().storage.clone();
    driver
        .clear()
        .await
        .map_err(|reason| SdkError::Storage { reason })
}

pub async fn get_json<T: DeserializeOwned>(key: &str) -> Result<Option<T>, SdkError> {
    let Some(raw) = get(key).await? else {
        return Ok(None);
    };
    let parsed = serde_json::from_str::<T>(&raw).map_err(|err| SdkError::Json {
        reason: err.to_string(),
    })?;
    Ok(Some(parsed))
}

pub async fn set_json<T: Serialize + ?Sized>(key: &str, value: &T) -> Result<(), SdkError> {
    let encoded = serde_json::to_string(value).map_err(|err| SdkError::Json {
        reason: err.to_string(),
    })?;
    set(key, &encoded).await
}
