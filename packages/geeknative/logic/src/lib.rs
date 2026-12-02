//! Reads `logic/src/` and writes `glue.rs` for `geeknative gen`.

mod abi;
mod emit;
mod scan;

pub use abi::Abi;
pub use emit::{write_glue, SdkStamp};
pub use scan::{scan_crate, scan_file};
