use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use geeknative_logic::{scan_file, write_shim, SDK_VERSION};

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
        Some("version") => {
            println!("{SDK_VERSION}");
            Ok(())
        }
        Some("prepare") => {
            let mut logic_dir = None;
            while let Some(arg) = args.next() {
                if arg == "--logic-dir" {
                    logic_dir = args.next().map(PathBuf::from);
                } else {
                    anyhow::bail!("unknown argument {arg}");
                }
            }
            let logic_dir = logic_dir.ok_or_else(|| anyhow::anyhow!("usage: geeknative-logic prepare --logic-dir <dir>"))?;
            let source = fs::read_to_string(logic_dir.join("src").join("lib.rs"))?;
            let abi = scan_file(&source)?;
            write_shim(&logic_dir, &abi)
        }
        _ => anyhow::bail!("usage: geeknative-logic prepare --logic-dir <dir>"),
    }
}
