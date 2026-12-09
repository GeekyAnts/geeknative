// Options for `geeknative create`, backed by the shared CLI schema in
// packages/geeknative/src/lib/create-schema.js.

import {
  buildCreateCommand,
  CONSISTENCY_LEVELS,
  CREATE_OPTIONS_SCHEMA,
  createConfigValid,
  DEFAULT_CREATE_CONFIG,
  defaultAppId,
  derivedIdentity,
  doctorChecks,
  isConsistencyLevel,
  isLogicMode,
  isPlatformId,
  LOGIC_MODES,
  PLATFORM_IDS,
  RUNNER_MODES,
  sanitizeIdSegment,
  shellQuote,
  slugFromFolder,
  titleCaseSlug,
  validateAppId,
  validateCreateConfig,
  validateDisplayName,
  validateFolder,
  type BuiltCommandFlag,
  type BuiltCreateCommand,
  type ConsistencyLevel,
  type CreateConfig,
  type CreateConfigErrors,
  type CreateSectionId,
  type LogicMode,
  type PlatformId,
  type RunnerMode,
} from "../../../packages/geeknative/src/lib/create-schema.js";

export {
  buildCreateCommand,
  CONSISTENCY_LEVELS,
  CREATE_OPTIONS_SCHEMA,
  createConfigValid,
  DEFAULT_CREATE_CONFIG,
  defaultAppId,
  derivedIdentity,
  doctorChecks,
  LOGIC_MODES,
  PLATFORM_IDS,
  RUNNER_MODES,
  sanitizeIdSegment,
  shellQuote,
  slugFromFolder,
  titleCaseSlug,
  validateAppId,
  validateCreateConfig,
  validateDisplayName,
  validateFolder,
};

export type {
  BuiltCommandFlag,
  BuiltCreateCommand,
  ConsistencyLevel,
  CreateConfig,
  CreateConfigErrors,
  CreateSectionId,
  LogicMode,
  PlatformId,
  RunnerMode,
};

export interface BuilderSectionMeta {
  id: CreateSectionId;
  index: string;
  label: string;
  title: string;
}

export const BUILDER_SECTIONS: BuilderSectionMeta[] = [
  { id: "project", index: "01", label: "Project", title: "Project details" },
  { id: "platforms", index: "02", label: "Platforms", title: "Platforms" },
  { id: "logic", index: "03", label: "Architecture", title: "Logic architecture" },
  { id: "consistency", index: "04", label: "Consistency", title: "Consistency" },
  { id: "setup", index: "05", label: "Setup", title: "Runner and setup" },
];

export interface PlatformOptionMeta {
  id: PlatformId;
  label: string;
  stack: string;
  body: string;
  generates: string[];
  needs: string;
}

export const PLATFORM_OPTIONS: PlatformOptionMeta[] = [
  {
    id: "ios",
    label: "iOS",
    stack: "SwiftUI + Swift Testing",
    body: "Native iOS 17+ app with Observation, Swift Testing, and generated Xcode identity settings.",
    generates: ["apps/ios/", ".claude/agents/ios-engineer.md"],
    needs: "Xcode on macOS",
  },
  {
    id: "android",
    label: "Android",
    stack: "Kotlin + Jetpack Compose",
    body: "Native Android app with Material 3 tokens, Navigation 3, and JUnit unit tests.",
    generates: ["apps/android/", ".claude/agents/android-engineer.md"],
    needs: "JDK 21 + Android SDK",
  },
  {
    id: "web",
    label: "Web",
    stack: "React + TanStack Start",
    body: "SSR-ready web app with file-based routes, Tailwind CSS design tokens, and Vitest.",
    generates: ["apps/web/", ".claude/agents/web-engineer.md"],
    needs: "Node 22 or later",
  },
];

export interface LogicOptionMeta {
  id: LogicMode;
  label: string;
  badge: string;
  flag: string;
  body: string;
  whereLogicLives: string;
  generatedFiles: string;
  requirements: string;
  note: string;
}

export const LOGIC_OPTIONS: LogicOptionMeta[] = [
  {
    id: "native",
    label: "Native per app",
    badge: "Default",
    flag: "--logic native",
    body: "Each selected app owns its view models and repositories in its native language. Best when you want zero Rust setup.",
    whereLogicLives: "Swift, Kotlin, and TypeScript inside apps/*/features/",
    generatedFiles: "Tokens, strings, icons, and identity only (no logic/ folder)",
    requirements: "No Rust toolchain needed",
    note: "Capability SDKs in contracts/app.json (such as location) and geeknative import-api require Shared Rust.",
  },
  {
    id: "shared",
    label: "Shared Rust",
    badge: "Rust crate",
    flag: "--logic shared",
    body: "One Rust crate holds reducers, stores, models, and OpenAPI HTTP clients, compiled into native bindings for every selected app.",
    whereLogicLives: "Single Rust crate in logic/src/",
    generatedFiles: "Logic.swift, Logic.kt, logic_bg.wasm, and typed view models",
    requirements: "Rust toolchain (rustup + target triples)",
    note: "Required for capability SDKs (location) and geeknative import-api.",
  },
];

export interface ConsistencyOptionMeta {
  id: ConsistencyLevel;
  label: string;
  badge: string;
  flag: string;
  body: string;
  specRule: string;
  lintBehavior: string;
}

export const CONSISTENCY_OPTIONS: ConsistencyOptionMeta[] = [
  {
    id: "adapted",
    label: "Adapted",
    badge: "Default",
    flag: "--consistency adapted",
    body: "Selected apps share user flows, contracts, copy, and tokens with native platform controls, while allowing platform-only features.",
    specRule: "Feature specs in spec/features/*.md may mark a platform n/a.",
    lintBehavior: "geeknative lint allows intentional platform differences.",
  },
  {
    id: "strict",
    label: "Strict",
    badge: "Full parity",
    flag: "--consistency strict",
    body: "Every selected app implements every feature, screen, and behavior with native platform controls.",
    specRule: "No selected platform can be marked n/a in spec/features/*.md.",
    lintBehavior: "geeknative lint fails if any feature spec omits a selected app.",
  },
];

export interface SetupOptionMeta {
  key: "install" | "git";
  title: string;
  enabledBadge: string;
  disabledFlag: string;
  enabledBody: string;
  disabledBody: string;
}

export const SETUP_OPTIONS: SetupOptionMeta[] = [
  {
    key: "install",
    title: "Install npm dependencies",
    enabledBadge: "Default",
    disabledFlag: "--no-install",
    enabledBody: "Runs npm install inside the new folder so geeknative and web workspace packages are ready immediately.",
    disabledBody: "Passes --no-install. Run npm install manually before running make check or make gen.",
  },
  {
    key: "git",
    title: "Initialize Git repository",
    enabledBadge: "Default",
    disabledFlag: "--no-git",
    enabledBody: "Runs git init, stages generated files, and creates an initial commit.",
    disabledBody: "Passes --no-git. Useful when creating a project inside an existing monorepo.",
  },
];

/** Matches doctorChecks() in packages/geeknative/src/lib/create-schema.js. */
export function doctorChecksLabel(platforms: readonly PlatformId[]): string {
  return doctorChecks(platforms);
}

export function followUpCommands(config: CreateConfig): { command: string; hint?: string }[] {
  const folder = config.folder.trim() || DEFAULT_CREATE_CONFIG.folder;
  const steps: { command: string; hint?: string }[] = [{ command: `cd ${shellQuote(folder)}` }];
  if (!config.install) {
    steps.push({ command: "npm install", hint: "skipped during create" });
  }
  steps.push(
    { command: "make doctor", hint: `checks ${doctorChecksLabel(config.platforms)}` },
    { command: "make check" },
  );
  return steps;
}

export function buildAppJsonPreview(config: CreateConfig): string {
  const folder = config.folder.trim() || DEFAULT_CREATE_CONFIG.folder;
  const derived = derivedIdentity(folder);
  const app = {
    name: config.name.trim() || derived.name,
    id: config.id.trim() || derived.id,
    version: "1.0.0",
    build: 1,
    defaultLocale: "en",
    consistency: config.consistency,
    platforms: PLATFORM_IDS.filter((id) => config.platforms.includes(id)),
    logic: config.logic,
  };
  return `${JSON.stringify(app, null, 2)}\n`;
}

export interface LayoutRow {
  path: string;
  detail: string;
  kept: boolean;
}

export function projectLayout(config: CreateConfig): LayoutRow[] {
  const kept = new Set(config.platforms);
  return [
    { path: "apps/ios", detail: kept.has("ios") ? "SwiftUI app" : "Left out", kept: kept.has("ios") },
    { path: "apps/android", detail: kept.has("android") ? "Jetpack Compose app" : "Left out", kept: kept.has("android") },
    { path: "apps/web", detail: kept.has("web") ? "TanStack Start app" : "Left out", kept: kept.has("web") },
    {
      path: "logic/",
      detail: config.logic === "shared" ? "Shared Rust crate" : "Omitted. State stays in each app",
      kept: config.logic === "shared",
    },
    { path: ".claude/agents/ios-engineer.md", detail: kept.has("ios") ? "iOS subagent" : "Left out", kept: kept.has("ios") },
    { path: ".claude/agents/android-engineer.md", detail: kept.has("android") ? "Android subagent" : "Left out", kept: kept.has("android") },
    { path: ".claude/agents/web-engineer.md", detail: kept.has("web") ? "Web subagent" : "Left out", kept: kept.has("web") },
  ];
}

export type TreeBadge = "generated" | "rust" | "agent" | "setup";

export interface ProjectTreeNode {
  id: string;
  name: string;
  kind: "folder" | "file";
  detail?: string;
  badge?: TreeBadge;
  defaultOpen?: boolean;
  children?: ProjectTreeNode[];
}

/**
 * Builds a faithful, collapsible file tree matching `template/` and `packages/geeknative/src/commands/create.js`.
 */
export function buildProjectTree(config: CreateConfig): ProjectTreeNode {
  const rawFolder = config.folder.trim() || DEFAULT_CREATE_CONFIG.folder;
  const derived = derivedIdentity(rawFolder);
  const displayName = config.name.trim() || derived.name;
  const appId = config.id.trim() || derived.id;
  const kept = new Set(PLATFORM_IDS.filter((id) => config.platforms.includes(id)));
  const shared = config.logic === "shared";

  const appNodes: ProjectTreeNode[] = [];

  if (kept.has("ios")) {
    appNodes.push({
      id: "apps/ios",
      name: "ios/",
      kind: "folder",
      detail: "SwiftUI + Swift Testing",
      defaultOpen: config.platforms.length === 1,
      children: [
        { id: "apps/ios/App.xcodeproj", name: "App.xcodeproj", kind: "file", detail: "Xcode project" },
        {
          id: "apps/ios/Config",
          name: "Config/",
          kind: "folder",
          children: [
            { id: "apps/ios/Config/Identity.xcconfig", name: "Identity.xcconfig", kind: "file", badge: "generated", detail: appId },
            { id: "apps/ios/Config/App.xcconfig", name: "App.xcconfig", kind: "file", detail: shared ? "Links Rust static lib" : "Native build config" },
          ],
        },
        {
          id: "apps/ios/App",
          name: "App/",
          kind: "folder",
          defaultOpen: true,
          children: [
            { id: "apps/ios/App/AppMain.swift", name: "AppMain.swift", kind: "file", detail: "@main entry" },
            {
              id: "apps/ios/App/Core",
              name: "Core/",
              kind: "folder",
              children: [
                { id: "apps/ios/App/Core/AppContainer.swift", name: "AppContainer.swift", kind: "file" },
                { id: "apps/ios/App/Core/RootView.swift", name: "RootView.swift", kind: "file" },
                ...(shared
                  ? [
                      { id: "apps/ios/App/Core/LogicSdk.swift", name: "LogicSdk.swift", kind: "file" as const, badge: "rust" as const, detail: "Rust SDK bridge" },
                      { id: "apps/ios/App/Core/LogicRealtime.swift", name: "LogicRealtime.swift", kind: "file" as const, badge: "rust" as const },
                    ]
                  : []),
              ],
            },
            {
              id: "apps/ios/App/Features",
              name: "Features/",
              kind: "folder",
              children: [
                { id: "apps/ios/App/Features/Home", name: "Home/HomeScreen.swift", kind: "file" },
                { id: "apps/ios/App/Features/Settings/Screen", name: "Settings/SettingsScreen.swift", kind: "file" },
                {
                  id: "apps/ios/App/Features/Settings/VM",
                  name: "Settings/SettingsViewModel.swift",
                  kind: "file",
                  badge: shared ? "generated" : undefined,
                  detail: shared ? "Backed by Rust store" : "Native Swift state",
                },
              ],
            },
            {
              id: "apps/ios/App/Generated",
              name: "Generated/",
              kind: "folder",
              badge: "generated",
              children: [
                { id: "apps/ios/App/Generated/AppIdentity.swift", name: "AppIdentity.swift", kind: "file", badge: "generated" },
                { id: "apps/ios/App/Generated/Localizable.xcstrings", name: "Localizable.xcstrings", kind: "file", badge: "generated" },
                ...(shared
                  ? [
                      { id: "apps/ios/App/Generated/Logic.swift", name: "Logic.swift", kind: "file" as const, badge: "rust" as const, detail: "UniFFI bindings" },
                      { id: "apps/ios/App/Generated/Rust", name: "Rust/", kind: "folder" as const, badge: "rust" as const, detail: "Compiled .a libs" },
                    ]
                  : []),
              ],
            },
          ],
        },
        { id: "apps/ios/AppTests", name: "AppTests/", kind: "folder", detail: "Swift Testing suite" },
      ],
    });
  }

  if (kept.has("android")) {
    appNodes.push({
      id: "apps/android",
      name: "android/",
      kind: "folder",
      detail: "Kotlin + Jetpack Compose",
      defaultOpen: config.platforms.length === 1,
      children: [
        { id: "apps/android/app/build.gradle.kts", name: "app/build.gradle.kts", kind: "file" },
        { id: "apps/android/app/identity.properties", name: "app/identity.properties", kind: "file", badge: "generated", detail: appId },
        {
          id: "apps/android/kotlin",
          name: "app/src/main/kotlin/app/",
          kind: "folder",
          defaultOpen: true,
          children: [
            { id: "apps/android/MainActivity.kt", name: "MainActivity.kt", kind: "file" },
            {
              id: "apps/android/core",
              name: "core/",
              kind: "folder",
              children: [
                { id: "apps/android/core/AppContainer.kt", name: "AppContainer.kt", kind: "file" },
                ...(shared
                  ? [
                      { id: "apps/android/core/LogicSdk.kt", name: "LogicSdk.kt", kind: "file" as const, badge: "rust" as const, detail: "Rust SDK bridge" },
                      { id: "apps/android/core/LogicRealtime.kt", name: "LogicRealtime.kt", kind: "file" as const, badge: "rust" as const },
                    ]
                  : []),
              ],
            },
            {
              id: "apps/android/features",
              name: "features/",
              kind: "folder",
              children: [
                { id: "apps/android/features/home", name: "home/HomeScreen.kt", kind: "file" },
                { id: "apps/android/features/settings/screen", name: "settings/SettingsScreen.kt", kind: "file" },
                {
                  id: "apps/android/features/settings/vm",
                  name: "settings/SettingsViewModel.kt",
                  kind: "file",
                  badge: shared ? "generated" : undefined,
                  detail: shared ? "Backed by Rust store" : "Native Kotlin state",
                },
              ],
            },
            {
              id: "apps/android/generated",
              name: "generated/",
              kind: "folder",
              badge: "generated",
              children: [
                { id: "apps/android/generated/AppIdentity.kt", name: "AppIdentity.kt", kind: "file", badge: "generated" },
                ...(shared
                  ? [{ id: "apps/android/generated/Logic.kt", name: "Logic.kt", kind: "file" as const, badge: "rust" as const, detail: "UniFFI bindings" }]
                  : []),
              ],
            },
          ],
        },
        { id: "apps/android/test", name: "app/src/test/kotlin/app/", kind: "folder", detail: "JUnit unit tests" },
      ],
    });
  }

  if (kept.has("web")) {
    appNodes.push({
      id: "apps/web",
      name: "web/",
      kind: "folder",
      detail: "React + TanStack Start",
      defaultOpen: config.platforms.length === 1,
      children: [
        { id: "apps/web/src/router.tsx", name: "src/router.tsx", kind: "file" },
        { id: "apps/web/src/routes", name: "src/routes/", kind: "folder", detail: "File-based URL routes" },
        {
          id: "apps/web/src/core",
          name: "src/core/",
          kind: "folder",
          children: [
            { id: "apps/web/src/core/AppContainer.ts", name: "AppContainer.ts", kind: "file" },
            ...(shared
              ? [{ id: "apps/web/src/core/LogicSdk.ts", name: "LogicSdk.ts", kind: "file" as const, badge: "rust" as const, detail: "WASM SDK bridge" }]
              : []),
          ],
        },
        {
          id: "apps/web/src/features",
          name: "src/features/",
          kind: "folder",
          children: [
            { id: "apps/web/src/features/home", name: "home/HomeScreen.tsx", kind: "file" },
            { id: "apps/web/src/features/settings/screen", name: "settings/SettingsScreen.tsx", kind: "file" },
            {
              id: "apps/web/src/features/settings/vm",
              name: "settings/settingsViewModel.ts",
              kind: "file",
              badge: shared ? "generated" : undefined,
              detail: shared ? "Backed by .wasm store" : "Native TS state",
            },
          ],
        },
        {
          id: "apps/web/src/generated",
          name: "src/generated/",
          kind: "folder",
          badge: "generated",
          children: [
            { id: "apps/web/src/generated/app.ts", name: "app.ts", kind: "file", badge: "generated" },
            { id: "apps/web/src/generated/tokens.css", name: "tokens.css", kind: "file", badge: "generated" },
            { id: "apps/web/src/generated/strings.ts", name: "strings.ts", kind: "file", badge: "generated" },
            ...(shared
              ? [{ id: "apps/web/src/generated/logic", name: "logic/logic_bg.wasm", kind: "file" as const, badge: "rust" as const, detail: "Compiled WebAssembly" }]
              : []),
          ],
        },
      ],
    });
  }

  const agentChildren: ProjectTreeNode[] = [];
  if (kept.has("ios")) {
    agentChildren.push({ id: ".claude/agents/ios", name: "ios-engineer.md", kind: "file", badge: "agent", detail: "SwiftUI subagent" });
  }
  if (kept.has("android")) {
    agentChildren.push({ id: ".claude/agents/android", name: "android-engineer.md", kind: "file", badge: "agent", detail: "Compose subagent" });
  }
  if (kept.has("web")) {
    agentChildren.push({ id: ".claude/agents/web", name: "web-engineer.md", kind: "file", badge: "agent", detail: "Web subagent" });
  }

  const rootChildren: ProjectTreeNode[] = [
    {
      id: "apps",
      name: "apps/",
      kind: "folder",
      detail: `${appNodes.length} ${appNodes.length === 1 ? "platform" : "platforms"}`,
      defaultOpen: true,
      children: appNodes,
    },
    ...(shared
      ? [
          {
            id: "logic",
            name: "logic/",
            kind: "folder" as const,
            badge: "rust" as const,
            detail: "Shared Rust crate",
            defaultOpen: true,
            children: [
              { id: "logic/Cargo.toml", name: "Cargo.toml", kind: "file" as const, detail: "Crate manifest" },
              { id: "logic/uniffi.toml", name: "uniffi.toml", kind: "file" as const, detail: "Swift + Kotlin FFI" },
              {
                id: "logic/src",
                name: "src/",
                kind: "folder" as const,
                defaultOpen: true,
                children: [
                  { id: "logic/src/lib.rs", name: "lib.rs", kind: "file" as const, detail: "Reducers and stores" },
                  { id: "logic/src/settings.rs", name: "settings.rs", kind: "file" as const, detail: "Starter store" },
                  { id: "logic/src/sdk.rs", name: "sdk.rs", kind: "file" as const, detail: "Capability SDKs" },
                ],
              },
            ],
          },
        ]
      : []),
    {
      id: "contracts",
      name: "contracts/",
      kind: "folder",
      detail: "Shared app contracts",
      defaultOpen: true,
      children: [
        { id: "contracts/app.json", name: "app.json", kind: "file", detail: `${displayName} · ${config.consistency}` },
        { id: "contracts/tokens.json", name: "tokens.json", kind: "file", detail: "Colors, type, spacing" },
        { id: "contracts/strings", name: "strings/en.json", kind: "file", detail: "User-facing copy" },
        { id: "contracts/icons.json", name: "icons.json", kind: "file", detail: "Lucide icons" },
        { id: "contracts/config.json", name: "config.json", kind: "file", detail: "Environments and secrets" },
      ],
    },
    {
      id: "spec",
      name: "spec/",
      kind: "folder",
      detail: `Specs (${config.consistency} parity)`,
      defaultOpen: false,
      children: [
        { id: "spec/navigation.md", name: "navigation.md", kind: "file", detail: "Screens and routes" },
        { id: "spec/decisions.md", name: "decisions.md", kind: "file", detail: `Consistency: ${config.consistency}` },
        { id: "spec/parity.md", name: "parity.md", kind: "file", badge: "generated", detail: "Updated by make parity" },
        {
          id: "spec/features",
          name: "features/",
          kind: "folder",
          children: [
            { id: "spec/features/home.md", name: "home.md", kind: "file" },
            { id: "spec/features/settings.md", name: "settings.md", kind: "file" },
          ],
        },
      ],
    },
    {
      id: ".claude",
      name: ".claude/",
      kind: "folder",
      detail: `${agentChildren.length} ${agentChildren.length === 1 ? "subagent" : "subagents"}`,
      defaultOpen: false,
      children: [
        { id: ".claude/settings.json", name: "settings.json", kind: "file", detail: "Subagent hooks" },
        { id: ".claude/agents", name: "agents/", kind: "folder", defaultOpen: true, children: agentChildren },
      ],
    },
    {
      id: ".geeknative",
      name: ".geeknative/",
      kind: "folder",
      detail: "Makefiles and playbooks",
      defaultOpen: false,
      children: [
        { id: ".geeknative/framework.mk", name: "framework.mk", kind: "file" },
        { id: ".geeknative/playbooks", name: "playbooks/", kind: "folder" },
        { id: ".geeknative/lock.json", name: "lock.json", kind: "file" },
      ],
    },
    { id: "AGENTS.md", name: "AGENTS.md", kind: "file", detail: "Agent build instructions" },
    { id: "PRODUCT.md", name: "PRODUCT.md", kind: "file", detail: "Product scope" },
    { id: "DESIGN.md", name: "DESIGN.md", kind: "file", detail: "Shared design tokens" },
    { id: "Makefile", name: "Makefile", kind: "file", detail: "make check, gen, run" },
    {
      id: "package.json",
      name: "package.json",
      kind: "file",
      detail: kept.has("web") ? `${derived.slug} (apps/web workspace)` : derived.slug,
    },
  ];

  if (config.install) {
    rootChildren.push({
      id: "node_modules",
      name: "node_modules/",
      kind: "folder",
      badge: "setup",
      detail: "Installed by npm install",
    });
  }

  if (config.git) {
    rootChildren.push({
      id: ".git",
      name: ".git/",
      kind: "folder",
      badge: "setup",
      detail: "Initialized with first commit",
    });
  }

  return {
    id: "root",
    name: `${rawFolder.replace(/\/+$/, "")}/`,
    kind: "folder",
    detail: `${kept.size} ${kept.size === 1 ? "app" : "apps"} · ${shared ? "shared Rust" : "native state"}`,
    defaultOpen: true,
    children: rootChildren,
  };
}

export function toolchainNotes(config: CreateConfig): string[] {
  const notes: string[] = [];
  if (config.platforms.includes("ios")) notes.push("Xcode on macOS, for the iOS app");
  if (config.platforms.includes("android")) notes.push("JDK 21 and the Android SDK, for the Android app");
  if (config.logic === "shared") notes.push("Rust toolchain (rustup), to compile logic/");
  notes.push("Node 22 or later");
  return notes;
}

export interface ParsedCreateSearch {
  config: CreateConfig;
  nameTouched: boolean;
  idTouched: boolean;
}

/** Missing keys keep the defaults. Unknown values are ignored. */
export function parseCreateSearch(search: string): ParsedCreateSearch {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const config: CreateConfig = { ...DEFAULT_CREATE_CONFIG, platforms: [...DEFAULT_CREATE_CONFIG.platforms] };

  const folder = params.get("folder");
  if (folder !== null) config.folder = folder;

  const derived = derivedIdentity(config.folder);
  let nameTouched = false;
  let idTouched = false;

  const name = params.get("name");
  if (name !== null) {
    config.name = name;
    nameTouched = true;
  } else if (folder !== null) config.name = derived.name;

  const id = params.get("id");
  if (id !== null) {
    config.id = id;
    idTouched = true;
  } else if (folder !== null) config.id = derived.id;

  if (params.has("platforms")) {
    const picked = (params.get("platforms") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(isPlatformId);
    config.platforms = PLATFORM_IDS.filter((id) => picked.includes(id));
  }

  const logic = params.get("logic");
  if (logic !== null && isLogicMode(logic)) config.logic = logic;

  const consistency = params.get("consistency");
  if (consistency !== null && isConsistencyLevel(consistency)) config.consistency = consistency;

  const runner = params.get("runner");
  if (runner === "npm" || runner === "npx") config.runner = runner;

  const install = params.get("install");
  if (install === "0" || install === "false") config.install = false;
  if (install === "1" || install === "true") config.install = true;

  const git = params.get("git");
  if (git === "0" || git === "false") config.git = false;
  if (git === "1" || git === "true") config.git = true;

  return { config, nameTouched, idTouched };
}

/** Only fields that differ from the defaults, so a stock project stays at /create/. */
export function serializeCreateQuery(config: CreateConfig): string {
  const params = new URLSearchParams();
  const derived = derivedIdentity(config.folder);
  if (config.folder !== DEFAULT_CREATE_CONFIG.folder) params.set("folder", config.folder);
  if (config.name !== derived.name) params.set("name", config.name);
  if (config.id !== derived.id) params.set("id", config.id);
  const platforms = PLATFORM_IDS.filter((id) => config.platforms.includes(id)).join(",");
  if (platforms !== PLATFORM_IDS.join(",")) params.set("platforms", platforms);
  if (config.logic !== DEFAULT_CREATE_CONFIG.logic) params.set("logic", config.logic);
  if (config.consistency !== DEFAULT_CREATE_CONFIG.consistency) params.set("consistency", config.consistency);
  if (config.runner !== DEFAULT_CREATE_CONFIG.runner) params.set("runner", config.runner);
  if (!config.install) params.set("install", "0");
  if (!config.git) params.set("git", "0");
  return params.toString();
}
