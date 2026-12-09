// Options for `geeknative create`, and the command the /create/ page copies.
// Flag names and checks match packages/geeknative/src/cli.js and codegen/app.js.

export const PLATFORM_IDS = ["ios", "android", "web"] as const;

export type PlatformId = (typeof PLATFORM_IDS)[number];
export type LogicMode = "native" | "shared";
export type ConsistencyLevel = "adapted" | "strict";
export type RunnerMode = "npm" | "npx";

export interface CreateConfig {
  folder: string;
  name: string;
  id: string;
  platforms: PlatformId[];
  logic: LogicMode;
  consistency: ConsistencyLevel;
  runner: RunnerMode;
  install: boolean;
  git: boolean;
}

export const DEFAULT_CREATE_CONFIG: CreateConfig = {
  folder: "my-app",
  name: "My App",
  id: "com.acme.myapp",
  platforms: [...PLATFORM_IDS],
  logic: "native",
  consistency: "adapted",
  runner: "npm",
  install: true,
  git: true,
};

export const PLATFORM_OPTIONS: {
  id: PlatformId;
  label: string;
  body: string;
  needs: string;
}[] = [
  {
    id: "ios",
    label: "iOS",
    body: "apps/ios in SwiftUI, with Observation and Swift Testing, and the ios-engineer subagent.",
    needs: "Xcode on macOS",
  },
  {
    id: "android",
    label: "Android",
    body: "apps/android in Kotlin and Jetpack Compose, with Navigation 3 and JUnit, and the android-engineer subagent.",
    needs: "A JDK and the Android SDK",
  },
  {
    id: "web",
    label: "Web",
    body: "apps/web in React and TanStack Start, with Tailwind CSS and Vitest, and the web-engineer subagent.",
    needs: "Node 22 or later",
  },
];

export const LOGIC_OPTIONS: {
  id: LogicMode;
  label: string;
  flag: string;
  body: string;
  note: string;
}[] = [
  {
    id: "native",
    label: "Separate on each app",
    flag: "--logic native",
    body: "Each app owns its view model and repository in Swift, Kotlin, or TypeScript. create leaves out logic/ and the Rust bindings. No Rust toolchain.",
    note: "Capability SDKs in contracts/app.json, such as location, and geeknative import-api need shared Rust. They are not available in this mode.",
  },
  {
    id: "shared",
    label: "Shared Rust",
    flag: "--logic shared",
    body: "One crate in logic/src/ holds the reducers, stores, shared models, and OpenAPI HTTP clients. make gen writes Logic.swift, Logic.kt, the web .wasm, and the view models.",
    note: "Required for capability SDKs (location) and geeknative import-api. You need a Rust toolchain.",
  },
];

export const CONSISTENCY_OPTIONS: {
  id: ConsistencyLevel;
  label: string;
  flag: string;
  body: string;
}[] = [
  {
    id: "adapted",
    label: "Adapted",
    flag: "--consistency adapted",
    body: "The apps you keep share flows, data, copy, and brand, with native controls. A feature spec may mark a platform n/a when that feature is not on it.",
  },
  {
    id: "strict",
    label: "Strict",
    flag: "--consistency strict",
    body: "Every selected app builds every feature, screen, and behavior. geeknative lint fails if a feature spec marks a platform n/a.",
  },
];

const FOLDER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export interface CreateConfigErrors {
  folder?: string;
  name?: string;
  id?: string;
  platforms?: string;
}

/** Same name and id rules as validateApp in packages/geeknative/src/codegen/app.js. */
export function validateCreateConfig(config: CreateConfig): CreateConfigErrors {
  const errors: CreateConfigErrors = {};
  const folder = config.folder.trim();
  if (!folder) errors.folder = "Enter a folder name.";
  else if (!FOLDER_PATTERN.test(folder)) errors.folder = "Use letters, numbers, dots, underscores, or hyphens, like my-app.";

  const name = config.name.trim();
  if (!name || /[\n$]|\/\//.test(config.name)) {
    errors.name = 'Use a display name without "$", "//", or line breaks.';
  }

  const id = config.id.trim();
  if (!ID_PATTERN.test(id)) errors.id = 'Use a reverse-DNS id like "com.acme.notes".';

  if (!config.platforms.length) errors.platforms = "Choose at least one app.";
  return errors;
}

export function createConfigValid(errors: CreateConfigErrors): boolean {
  return !errors.folder && !errors.name && !errors.id && !errors.platforms;
}

/** Last path segment, slugged the way `geeknative create` names the npm package. */
export function slugFromFolder(folder: string): string {
  const base = folder.split(/[/\\]/).filter(Boolean).at(-1) ?? "";
  return base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
}

export function titleCaseSlug(slug: string): string {
  const words = slug.split("-").filter(Boolean);
  if (!words.length) return "App";
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
}

export function defaultAppId(slug: string): string {
  return `com.acme.${slug.replace(/-/g, "") || "app"}`;
}

export function derivedIdentity(folder: string): { name: string; id: string } {
  const slug = slugFromFolder(folder);
  return { name: titleCaseSlug(slug), id: defaultAppId(slug) };
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9._@/:-]+$/.test(value)) return value;
  return `"${value.replace(/[\\"$`]/g, (ch) => `\\${ch}`)}"`;
}

export interface BuiltCreateCommand {
  /** One line, safe to paste. */
  line: string;
  /** Same command, broken with shell continuations. */
  script: string;
}

/**
 * Always passes --platforms and --logic. A terminal with those flags omitted
 * would prompt instead of using the choices on this page.
 */
export function buildCreateCommand(config: CreateConfig): BuiltCreateCommand {
  const folder = shellQuote(config.folder.trim() || DEFAULT_CREATE_CONFIG.folder);
  const platforms = PLATFORM_IDS.filter((id) => config.platforms.includes(id));
  const flags = [
    `--name ${shellQuote(config.name.trim() || DEFAULT_CREATE_CONFIG.name)}`,
    `--id ${shellQuote(config.id.trim() || DEFAULT_CREATE_CONFIG.id)}`,
    `--platforms ${platforms.join(",")}`,
    `--logic ${config.logic}`,
    `--consistency ${config.consistency}`,
  ];
  if (!config.install) flags.push("--no-install");
  if (!config.git) flags.push("--no-git");

  const head = config.runner === "npm" ? `npm create geeknative@latest ${folder} --` : `npx geeknative@latest create ${folder}`;
  const lines = [`${head} \\`, ...flags.map((flag, index) => (index === flags.length - 1 ? `  ${flag}` : `  ${flag} \\`))];
  return { line: `${head} ${flags.join(" ")}`, script: lines.join("\n") };
}

/** Matches doctorChecks() in packages/geeknative/src/commands/create.js (Java omitted, as in the CLI next-steps line). */
export function doctorChecksLabel(platforms: readonly PlatformId[]): string {
  const parts: string[] = [];
  if (platforms.includes("ios")) parts.push("Xcode");
  if (platforms.includes("android")) parts.push("the Android SDK");
  parts.push("Node");
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export function followUpCommands(config: CreateConfig): { command: string; hint?: string }[] {
  const folder = config.folder.trim() || DEFAULT_CREATE_CONFIG.folder;
  return [
    { command: `cd ${shellQuote(folder)}` },
    { command: "make doctor", hint: `checks ${doctorChecksLabel(config.platforms)}` },
    { command: "make check" },
  ];
}

export function buildAppJsonPreview(config: CreateConfig): string {
  const app = {
    name: config.name.trim() || DEFAULT_CREATE_CONFIG.name,
    id: config.id.trim() || DEFAULT_CREATE_CONFIG.id,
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

export function toolchainNotes(config: CreateConfig): string[] {
  const notes: string[] = [];
  if (config.platforms.includes("ios")) notes.push("Xcode on macOS, for the iOS app");
  if (config.platforms.includes("android")) notes.push("A JDK and the Android SDK, for the Android app");
  if (config.logic === "shared") notes.push("Rust, to build logic/");
  notes.push("Node 22 or later");
  return notes;
}

export interface ParsedCreateSearch {
  config: CreateConfig;
  nameTouched: boolean;
  idTouched: boolean;
}

function isPlatformId(value: string): value is PlatformId {
  return (PLATFORM_IDS as readonly string[]).includes(value);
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
  if (logic === "native" || logic === "shared") config.logic = logic;

  const consistency = params.get("consistency");
  if (consistency === "adapted" || consistency === "strict") config.consistency = consistency;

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
