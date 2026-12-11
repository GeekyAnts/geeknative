//! SQLite for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The database call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Result of a write. Row ids above `2^53` are not preserved in the JSON envelope.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunResult {
    pub last_insert_row_id: i64,
    pub changes: i64,
}

/// Result of a prepared statement. `rows` is empty for a write.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ExecuteResult {
    pub last_insert_row_id: i64,
    pub changes: i64,
    pub rows: Vec<Value>,
}

/// A statement compiled on the host. Pass `statement` to `execute` and `finalize`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreparedStatement {
    pub statement: String,
}

#[derive(Serialize)]
struct DatabaseBody<'a> {
    database: &'a str,
}

#[derive(Serialize)]
struct SourceBody<'a> {
    database: &'a str,
    source: &'a str,
}

#[derive(Serialize)]
struct SqlBody<'a> {
    database: &'a str,
    source: &'a str,
    params: &'a Value,
}

#[derive(Serialize)]
struct StatementBody<'a> {
    statement: &'a str,
}

#[derive(Serialize)]
struct ExecuteBody<'a> {
    statement: &'a str,
    params: &'a Value,
}

/// Opens `database` and keeps one connection. Opening it again is a no-op.
pub async fn open(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "open", &DatabaseBody { database }).await
}

/// Closes the connection and writes the file.
pub async fn close(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "close", &DatabaseBody { database }).await
}

/// Closes the connection, if it is open, and deletes the file.
pub async fn delete_database(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "delete_database", &DatabaseBody { database }).await
}

/// Runs one or more SQL statements. Parameters are not bound.
pub async fn exec(database: &str, source: &str) -> Result<(), PluginError> {
    invoke("sqlite", "exec", &SourceBody { database, source }).await
}

/// Runs one statement. `params` is an array for `?` or an object for `$name`, `:name`, and `@name`.
pub async fn run(database: &str, source: &str, params: &Value) -> Result<RunResult, PluginError> {
    invoke("sqlite", "run", &SqlBody { database, source, params }).await
}

/// Returns the first row, or `None` when the query has no row.
pub async fn get_first(database: &str, source: &str, params: &Value) -> Result<Option<Value>, PluginError> {
    invoke("sqlite", "get_first", &SqlBody { database, source, params }).await
}

/// Returns every row from one statement.
pub async fn get_all(database: &str, source: &str, params: &Value) -> Result<Vec<Value>, PluginError> {
    invoke("sqlite", "get_all", &SqlBody { database, source, params }).await
}

/// Compiles one statement and returns its host id.
pub async fn prepare(database: &str, source: &str) -> Result<PreparedStatement, PluginError> {
    invoke("sqlite", "prepare", &SourceBody { database, source }).await
}

/// Binds `params` to a prepared statement and runs it.
pub async fn execute(statement: &str, params: &Value) -> Result<ExecuteResult, PluginError> {
    invoke("sqlite", "execute", &ExecuteBody { statement, params }).await
}

/// Releases a prepared statement.
pub async fn finalize(statement: &str) -> Result<(), PluginError> {
    invoke("sqlite", "finalize", &StatementBody { statement }).await
}

/// Starts a transaction with `BEGIN IMMEDIATE`.
pub async fn begin(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "begin", &DatabaseBody { database }).await
}

/// Commits the open transaction.
pub async fn commit(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "commit", &DatabaseBody { database }).await
}

/// Rolls back the open transaction.
pub async fn rollback(database: &str) -> Result<(), PluginError> {
    invoke("sqlite", "rollback", &DatabaseBody { database }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn run_uses_the_shared_plugin_host() {
        install_mock_plugin("sqlite", |method, payload| {
            assert_eq!(method, "run");
            assert!(payload.contains("app.db"));
            assert!(payload.contains("INSERT"));
            assert!(payload.contains("aaa"));
            Ok(json!({ "last_insert_row_id": 1, "changes": 1 }))
        });
        let result = run("app.db", "INSERT INTO test (value) VALUES (?)", &json!(["aaa"]))
            .await
            .unwrap();
        assert_eq!(result.last_insert_row_id, 1);
        assert_eq!(result.changes, 1);
        clear_mock_plugins();
    }
}
