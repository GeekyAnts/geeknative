use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use geeknative_logic::{scan_crate, write_glue, SdkStamp};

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
            let mut wasm_bindgen_futures = None;
            let mut js_sys = None;
            let mut serde = None;
            let mut serde_json = None;
            let mut async_trait = None;
            let mut sdks: Vec<String> = Vec::new();
            let mut abi_out = None;
            while let Some(arg) = args.next() {
                match arg.as_str() {
                    "--logic-dir" => logic_dir = args.next().map(PathBuf::from),
                    "--sdk-version" => sdk_version = args.next(),
                    "--uniffi" => uniffi = args.next(),
                    "--wasm-bindgen" => wasm_bindgen = args.next(),
                    "--wasm-bindgen-futures" => wasm_bindgen_futures = args.next(),
                    "--js-sys" => js_sys = args.next(),
                    "--serde" => serde = args.next(),
                    "--serde-json" => serde_json = args.next(),
                    "--async-trait" => async_trait = args.next(),
                    "--sdk" => {
                        if let Some(id) = args.next() {
                            sdks.push(id);
                        }
                    }
                    "--abi-out" => abi_out = args.next().map(PathBuf::from),
                    other => anyhow::bail!("unknown argument {other}"),
                }
            }
            let logic_dir = logic_dir.ok_or_else(|| {
                anyhow::anyhow!(
                    "usage: geeknative-logic prepare --logic-dir <dir> --sdk-version <version> --uniffi <pin> --wasm-bindgen <pin> --wasm-bindgen-futures <pin> --js-sys <pin> --serde <pin> --serde-json <pin> --async-trait <pin> [--sdk <id>...] [--abi-out <file>]"
                )
            })?;
            let sdk = SdkStamp {
                version: &sdk_version
                    .ok_or_else(|| anyhow::anyhow!("prepare requires --sdk-version"))?,
                uniffi: &uniffi.ok_or_else(|| anyhow::anyhow!("prepare requires --uniffi"))?,
                wasm_bindgen: &wasm_bindgen
                    .ok_or_else(|| anyhow::anyhow!("prepare requires --wasm-bindgen"))?,
                wasm_bindgen_futures: &wasm_bindgen_futures
                    .ok_or_else(|| anyhow::anyhow!("prepare requires --wasm-bindgen-futures"))?,
                js_sys: &js_sys.ok_or_else(|| anyhow::anyhow!("prepare requires --js-sys"))?,
                serde: &serde.ok_or_else(|| anyhow::anyhow!("prepare requires --serde"))?,
                serde_json: &serde_json
                    .ok_or_else(|| anyhow::anyhow!("prepare requires --serde-json"))?,
                async_trait: &async_trait
                    .ok_or_else(|| anyhow::anyhow!("prepare requires --async-trait"))?,
                sdks: &sdks,
            };
            let abi = scan_crate(&logic_dir.join("src"))?;
            if let Some(path) = abi_out {
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)?;
                }
                fs::write(&path, serde_json::to_string(&abi)?)?;
            }
            write_glue(&logic_dir, &abi, &sdk)
        }
        _ => anyhow::bail!(
            "usage: geeknative-logic prepare --logic-dir <dir> --sdk-version <version> --uniffi <pin> --wasm-bindgen <pin> --wasm-bindgen-futures <pin> --js-sys <pin> --serde <pin> --serde-json <pin> --async-trait <pin> [--sdk <id>...] [--abi-out <file>]"
        ),
    }
}
