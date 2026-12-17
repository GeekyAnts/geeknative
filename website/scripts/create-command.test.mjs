import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAppJsonPreview,
  buildProjectTree,
  DEFAULT_CREATE_CONFIG,
  followUpCommands,
  parseCreateSearch,
  serializeCreateQuery,
  toolchainNotes,
} from "../src/lib/create-command.ts";

function flattenTreeIds(node) {
  const ids = [node.id];
  for (const child of node.children ?? []) {
    ids.push(...flattenTreeIds(child));
  }
  return ids;
}

test("buildProjectTree reflects selected platforms, native vs shared Rust files, and setup flags", () => {
  const nativeWebIos = buildProjectTree({
    ...DEFAULT_CREATE_CONFIG,
    folder: "habit-tracker",
    platforms: ["ios", "web"],
    logic: "native",
    install: false,
    git: false,
  });

  assert.equal(nativeWebIos.name, "habit-tracker/");
  const nativeIds = new Set(flattenTreeIds(nativeWebIos));
  assert.ok(nativeIds.has("apps/ios"));
  assert.ok(nativeIds.has("apps/web"));
  assert.ok(!nativeIds.has("apps/android"));
  assert.ok(!nativeIds.has("logic"));
  assert.ok(!nativeIds.has("apps/ios/App/Generated/Logic.swift"));
  assert.ok(!nativeIds.has("apps/web/src/generated/logic"));
  assert.ok(nativeIds.has(".claude/agents/ios"));
  assert.ok(nativeIds.has(".claude/agents/web"));
  assert.ok(!nativeIds.has(".claude/agents/android"));
  assert.ok(!nativeIds.has("node_modules"));
  assert.ok(!nativeIds.has(".git"));

  const sharedAll = buildProjectTree({
    ...DEFAULT_CREATE_CONFIG,
    logic: "shared",
    install: true,
    git: true,
  });
  const sharedIds = new Set(flattenTreeIds(sharedAll));
  assert.ok(sharedIds.has("logic"));
  assert.ok(sharedIds.has("logic/Cargo.toml"));
  assert.ok(sharedIds.has("apps/ios/App/Generated/Logic.swift"));
  assert.ok(sharedIds.has("apps/android/generated/Logic.kt"));
  assert.ok(sharedIds.has("apps/web/src/generated/logic"));
  assert.ok(sharedIds.has("node_modules"));
  assert.ok(sharedIds.has(".git"));
});

test("parseCreateSearch and serializeCreateQuery round-trip custom configurations", () => {
  assert.equal(serializeCreateQuery(DEFAULT_CREATE_CONFIG), "");

  const custom = {
    folder: "travel-log",
    name: "Travel Log Pro",
    id: "io.acme.travellog",
    platforms: ["android", "web"],
    logic: "shared",
    consistency: "strict",
    runner: "npx",
    install: false,
    git: false,
  };
  const query = serializeCreateQuery(custom);
  const parsed = parseCreateSearch(`?${query}`);
  assert.deepEqual(parsed.config, custom);
  assert.equal(parsed.nameTouched, true);
  assert.equal(parsed.idTouched, true);
});

test("followUpCommands and toolchainNotes adapt to install and logic options", () => {
  const skippedInstall = followUpCommands({
    ...DEFAULT_CREATE_CONFIG,
    folder: "notes",
    platforms: ["web"],
    install: false,
  });
  assert.deepEqual(
    skippedInstall.map((step) => step.command),
    ["cd notes", "npm install", "make doctor", "make check"],
  );

  const sharedNotes = toolchainNotes({
    ...DEFAULT_CREATE_CONFIG,
    platforms: ["ios"],
    logic: "shared",
  });
  assert.ok(sharedNotes.some((note) => note.includes("Xcode")));
  assert.ok(sharedNotes.some((note) => note.includes("Rust")));
  assert.ok(!sharedNotes.some((note) => note.includes("Android SDK")));
});

test("buildAppJsonPreview matches contracts/app.json fields", () => {
  const preview = JSON.parse(
    buildAppJsonPreview({
      ...DEFAULT_CREATE_CONFIG,
      folder: "pulse",
      name: "",
      id: "",
      platforms: ["web", "ios"],
      logic: "shared",
      consistency: "strict",
    }),
  );
  assert.deepEqual(preview, {
    name: "Pulse",
    id: "com.acme.pulse",
    version: "1.0.0",
    build: 1,
    defaultLocale: "en",
    consistency: "strict",
    platforms: ["ios", "web"],
    logic: "shared",
  });
});
