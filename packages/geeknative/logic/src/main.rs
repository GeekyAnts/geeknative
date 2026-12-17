use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use geeknative_logic::{scan_file, write_glue, SdkStamp};

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("logic: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> anyhow::Result<()> {
    let mut args = env::args().skip(1);
    match args.next().as_deref() {
        Some("prepare") => {
            let mut logic_dir = None;
            let mut sdk_version = None;
            let mut uniffi = None;
            let mut wasm_bindgen = None;
            let mut abi_out = None;
            while let Some(arg) = args.next() {
                match arg.as_str() {
                    "--logic-dir" => logic_dir = args.next().map(PathBuf::from),
                    "--sdk-version" => sdk_version = args.next(),
                    "--uniffi" => uniffi = args.next(),
                    "--wasm-bindgen" => wasm_bindgen = args.next(),
                    "--abi-out" => abi_out = args.next().map(PathBuf::from),
                    other => anyhow::bail!("unknown argument {other}"),
                }
            }
            let logic_dir = logic_dir.ok_or_else(|| anyhow::anyhow!("usage: geeknative-logic prepare --logic-dir <dir> --sdk-version <version> --uniffi <pin> --wasm-bindgen <pin> [--abi-out <file>]"))?;
            let sdk = SdkStamp {
                version: &sdk_version.ok_or_else(|| anyhow::anyhow!("prepare requires --sdk-version"))?,
                uniffi: &uniffi.ok_or_else(|| anyhow::anyhow!("prepare requires --uniffi"))?,
                wasm_bindgen: &wasm_bindgen.ok_or_else(|| anyhow::anyhow!("prepare requires --wasm-bindgen"))?,
            };
            let source = fs::read_to_string(logic_dir.join("src").join("lib.rs"))?;
            let abi = scan_file(&source)?;
            if let Some(path) = abi_out {
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)?;
                }
                fs::write(&path, serde_json::to_string(&abi)?)?;
            }
            write_glue(&logic_dir, &abi, &sdk)
        }
        _ => anyhow::bail!("usage: geeknative-logic prepare --logic-dir <dir> --sdk-version <version> --uniffi <pin> --wasm-bindgen <pin> [--abi-out <file>]"),
    }
}
