# geeknative-sqlite

SQLite for a geeknative app. App Rust calls `geeknative_sqlite::open` and `geeknative_sqlite::run`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package run the SQL and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sqlite
```

| Function | What it does |
|---|---|
| `open(database) -> Result<(), PluginError>` | Opens `database` and keeps one connection. Opening it again is a no-op. |
| `close(database) -> Result<(), PluginError>` | Closes the connection and writes the file. |
| `delete_database(database) -> Result<(), PluginError>` | Closes the connection, if it is open, and deletes the file. |
| `exec(database, source) -> Result<(), PluginError>` | Runs one or more SQL statements. Parameters are not bound. |
| `run(database, source, params) -> Result<RunResult, PluginError>` | Runs one statement. `params` is an array for `?` or an object for `$name`, `:name`, and `@name`. |
| `get_first(database, source, params) -> Result<Option<Value>, PluginError>` | Returns the first row, or `None` when the query has no row. |
| `get_all(database, source, params) -> Result<Vec<Value>, PluginError>` | Returns every row from one statement. |
| `prepare(database, source) -> Result<PreparedStatement, PluginError>` | Compiles one statement and returns its host id. |
| `execute(statement, params) -> Result<ExecuteResult, PluginError>` | Binds `params` to a prepared statement and runs it. |
| `finalize(statement) -> Result<(), PluginError>` | Releases a prepared statement. |
| `begin(database) -> Result<(), PluginError>` | Starts a transaction with `BEGIN IMMEDIATE`. |
| `commit(database) -> Result<(), PluginError>` | Commits the open transaction. |
| `rollback(database) -> Result<(), PluginError>` | Rolls back the open transaction. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:sqlite`, then `@geeknative/sqlite` on npm.
