use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use binding_perf::{
    catalog_reduce, native_catalog_tick, native_select_appearance, CatalogAction, CatalogStore,
    SettingsAction, SettingsStore, Appearance,
};

struct CountingAlloc;

static ALLOCATED: AtomicU64 = AtomicU64::new(0);

unsafe impl GlobalAlloc for CountingAlloc {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATED.fetch_add(layout.size() as u64, Ordering::Relaxed);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static GLOBAL: CountingAlloc = CountingAlloc;

fn main() {
    let settings_native = sample(2_000, || {
        let _ = native_select_appearance(Appearance::Dark);
    });
    let settings_shared = sample(2_000, || {
        let mut store = SettingsStore::new();
        let step = store.dispatch(SettingsAction::SelectAppearance {
            appearance: Appearance::Dark,
        });
        std::hint::black_box(step);
    });

    let mut catalog = CatalogStore::new();
    let catalog_select = sample(200, || {
        let step = catalog.dispatch(CatalogAction::Select { id: "p0".into() });
        std::hint::black_box((step.effects, step.state.selected_id, step.state.products.len()));
    });
    let catalog_search = sample(200, || {
        let mut query = String::new();
        for ch in "running shoes".chars() {
            query.push(ch);
            let step = catalog.dispatch(CatalogAction::SetQuery {
                query: query.clone(),
            });
            std::hint::black_box(step.state.products.len());
        }
    });
    let catalog_tick = sample(200, || {
        let step = catalog.dispatch(CatalogAction::Tick);
        std::hint::black_box((step.effects, step.state.revision, step.state.products.len()));
    });
    let catalog_burst = sample(50, || {
        for _ in 0..60 {
            let step = catalog.dispatch(CatalogAction::Tick);
            std::hint::black_box(step.state.revision);
        }
    });

    let catalog_state = catalog.state();
    let clone_products = sample(200, || {
        std::hint::black_box(catalog_state.products.clone());
    });
    let clone_query = sample(2_000, || {
        std::hint::black_box(catalog_state.query.clone());
    });
    let clone_selected = sample(2_000, || {
        std::hint::black_box(catalog_state.selected_id.clone());
    });
    let clone_state = sample(200, || {
        std::hint::black_box(catalog_state.clone());
    });

    let mut native_catalog = binding_perf::catalog_load();
    let native_tick = sample(2_000, || {
        native_catalog_tick(&mut native_catalog);
        std::hint::black_box(native_catalog.revision);
    });
    let native_reduce_tick = sample(200, || {
        let step = catalog_reduce(native_catalog.clone(), CatalogAction::Tick);
        native_catalog = step.state;
        std::hint::black_box(native_catalog.revision);
    });

    let rss_kb = rss_kb();
    println!(
        "{{\n  \"settingsNativeNs\": {},\n  \"settingsSharedInProcess\": {},\n  \"catalogSelect\": {},\n  \"catalogSearch\": {},\n  \"catalogTick\": {},\n  \"catalogBurst60\": {},\n  \"cloneCatalogProducts\": {},\n  \"cloneCatalogQuery\": {},\n  \"cloneCatalogSelectedId\": {},\n  \"cloneCatalogState\": {},\n  \"nativeCatalogTickNs\": {},\n  \"nativeCatalogReduceClone\": {},\n  \"rssKb\": {},\n  \"ffiCallsPerSharedAction\": 1\n}}",
        settings_native.p50,
        stats_json(&settings_shared),
        stats_json(&catalog_select),
        stats_json(&catalog_search),
        stats_json(&catalog_tick),
        stats_json(&catalog_burst),
        stats_json(&clone_products),
        stats_json(&clone_query),
        stats_json(&clone_selected),
        stats_json(&clone_state),
        native_tick.p50,
        stats_json(&native_reduce_tick),
        rss_kb
    );
}

struct Stats {
    p50: u64,
    p95: u64,
    p99: u64,
    alloc_bytes_p50: u64,
}

fn sample(count: usize, mut body: impl FnMut()) -> Stats {
    for _ in 0..20 {
        body();
    }
    let mut times = Vec::with_capacity(count);
    let mut allocs = Vec::with_capacity(count);
    for _ in 0..count {
        let before = ALLOCATED.load(Ordering::Relaxed);
        let start = Instant::now();
        body();
        times.push(start.elapsed().as_nanos() as u64);
        allocs.push(ALLOCATED.load(Ordering::Relaxed).saturating_sub(before));
    }
    times.sort_unstable();
    allocs.sort_unstable();
    Stats {
        p50: percentile(&times, 50),
        p95: percentile(&times, 95),
        p99: percentile(&times, 99),
        alloc_bytes_p50: percentile(&allocs, 50),
    }
}

fn percentile(sorted: &[u64], pct: usize) -> u64 {
    if sorted.is_empty() {
        return 0;
    }
    let index = ((sorted.len() - 1) * pct) / 100;
    sorted[index]
}

fn stats_json(stats: &Stats) -> String {
    format!(
        "{{ \"p50Ns\": {}, \"p95Ns\": {}, \"p99Ns\": {}, \"allocBytesP50\": {} }}",
        stats.p50, stats.p95, stats.p99, stats.alloc_bytes_p50
    )
}

fn rss_kb() -> u64 {
    std::fs::read_to_string("/proc/self/statm")
        .ok()
        .and_then(|text| text.split_whitespace().nth(1)?.parse::<u64>().ok())
        .map(|pages| pages * 4)
        .unwrap_or_else(macos_rss_kb)
}

fn macos_rss_kb() -> u64 {
    let output = std::process::Command::new("ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output()
        .ok();
    output
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .and_then(|text| text.trim().parse().ok())
        .unwrap_or(0)
}
