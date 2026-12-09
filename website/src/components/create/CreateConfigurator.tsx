"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CodePane } from "@/components/ui/Code";
import {
  CONSISTENCY_OPTIONS,
  DEFAULT_CREATE_CONFIG,
  LOGIC_OPTIONS,
  PLATFORM_IDS,
  PLATFORM_OPTIONS,
  buildAppJsonPreview,
  buildCreateCommand,
  createConfigValid,
  derivedIdentity,
  followUpCommands,
  parseCreateSearch,
  projectLayout,
  serializeCreateQuery,
  toolchainNotes,
  validateCreateConfig,
  type CreateConfig,
  type PlatformId,
} from "@/lib/create-command";

const inputClass =
  "mt-2 w-full rounded-[12px] bg-white px-4 py-3 text-[15px] tracking-[-0.01em] ring-1 ring-inset ring-line outline-none transition-shadow focus:ring-ink";

export function CreateConfigurator() {
  const [config, setConfig] = useState<CreateConfig>({
    ...DEFAULT_CREATE_CONFIG,
    platforms: [...DEFAULT_CREATE_CONFIG.platforms],
  });
  const [nameTouched, setNameTouched] = useState(false);
  const [idTouched, setIdTouched] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<"app" | "layout">("app");

  useEffect(() => {
    const parsed = parseCreateSearch(window.location.search);
    setConfig(parsed.config);
    setNameTouched(parsed.nameTouched);
    setIdTouched(parsed.idTouched);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const query = serializeCreateQuery(config);
    const next = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [config, hydrated]);

  const errors = validateCreateConfig(config);
  const valid = createConfigValid(errors);
  const command = buildCreateCommand(config);
  const steps = followUpCommands(config);
  const omitted = PLATFORM_OPTIONS.filter((option) => !config.platforms.includes(option.id));

  const setFolder = (folder: string) => {
    setConfig((current) => {
      const derived = derivedIdentity(folder);
      return {
        ...current,
        folder,
        name: nameTouched ? current.name : derived.name,
        id: idTouched ? current.id : derived.id,
      };
    });
  };

  const togglePlatform = (id: PlatformId) => {
    setConfig((current) => {
      const selected = current.platforms.includes(id);
      if (selected && current.platforms.length === 1) return current;
      const next = selected ? current.platforms.filter((platform) => platform !== id) : [...current.platforms, id];
      return { ...current, platforms: PLATFORM_IDS.filter((platform) => next.includes(platform)) };
    });
  };

  const reset = () => {
    setConfig({ ...DEFAULT_CREATE_CONFIG, platforms: [...DEFAULT_CREATE_CONFIG.platforms] });
    setNameTouched(false);
    setIdTouched(false);
    setCopied(false);
  };

  const copy = async () => {
    if (!valid) return;
    try {
      await navigator.clipboard.writeText(command.script);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-14 grid grid-cols-1 gap-y-16 xl:grid-cols-12 xl:gap-x-10">
      <div className="xl:col-span-7">
        <Section
          index="01"
          title="Project"
          hint="The folder is the path you pass to create. The name and id are written to contracts/app.json. Leave name and id alone and they follow the folder."
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Folder" htmlFor="create-folder" error={errors.folder} className="sm:col-span-2">
              <input
                id="create-folder"
                value={config.folder}
                onChange={(event) => setFolder(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={errors.folder ? true : undefined}
                className={inputClass}
              />
            </Field>
            <Field label="Display name" htmlFor="create-name" flag="--name" error={errors.name}>
              <input
                id="create-name"
                value={config.name}
                onChange={(event) => {
                  setNameTouched(true);
                  setConfig((current) => ({ ...current, name: event.target.value }));
                }}
                aria-invalid={errors.name ? true : undefined}
                className={inputClass}
              />
            </Field>
            <Field label="App id" htmlFor="create-id" flag="--id" error={errors.id}>
              <input
                id="create-id"
                value={config.id}
                onChange={(event) => {
                  setIdTouched(true);
                  setConfig((current) => ({ ...current, id: event.target.value }));
                }}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={errors.id ? true : undefined}
                className={`${inputClass} font-mono text-[13px]`}
              />
            </Field>
          </div>
        </Section>

        <Section
          index="02"
          title="Apps"
          hint="Choose the apps this project will maintain. create copies only those trees, and make check builds only those."
        >
          <ul className="grid grid-cols-1 gap-3">
            {PLATFORM_OPTIONS.map((option) => {
              const selected = config.platforms.includes(option.id);
              return (
                <li key={option.id}>
                  <Card
                    selected={selected}
                    onToggle={() => togglePlatform(option.id)}
                    title={option.label}
                    flag={option.id}
                    body={option.body}
                    meta={option.needs}
                    inputType="checkbox"
                    name="platforms"
                  />
                </li>
              );
            })}
          </ul>
          {errors.platforms ? <p className="mt-3 text-[13px] text-brand">{errors.platforms}</p> : null}
          {omitted.length ? (
            <p className="mt-4 text-[15px] leading-[1.6] text-ink/65">
              create leaves out {omitted.map((option) => (option.id === "web" ? "web" : option.label)).join(" and ")}. Add {omitted.length === 1 ? "it" : "them"} later with{" "}
              <code className="text-[13px] text-ink">npx geeknative add {omitted.map((option) => option.id).join(",")}</code>.
            </p>
          ) : (
            <p className="mt-4 text-[15px] leading-[1.6] text-ink/65">All three apps are included. Uncheck any you will not maintain.</p>
          )}
        </Section>

        <Section
          index="03"
          title="Product state"
          hint="Where the view model lives. A terminal with no --logic flag asks this question. The command below always passes the flag, so it does not prompt."
        >
          <ul className="grid grid-cols-1 gap-3">
            {LOGIC_OPTIONS.map((option) => (
              <li key={option.id}>
                <Card
                  selected={config.logic === option.id}
                  onToggle={() => setConfig((current) => ({ ...current, logic: option.id }))}
                  title={option.label}
                  flag={option.flag}
                  body={option.body}
                  meta={option.id === "native" ? "Default" : "Rust crate"}
                  inputType="radio"
                  name="logic"
                />
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[15px] leading-[1.6] text-ink/65">
            {LOGIC_OPTIONS.find((option) => option.id === config.logic)?.note} Switch later with{" "}
            <code className="text-[13px] text-ink">npx geeknative logic {config.logic === "native" ? "shared" : "native"}</code>. See{" "}
            <Link href="/docs/concepts/architecture/" className="text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
              how the apps are structured
            </Link>
            .
          </p>
        </Section>

        <Section
          index="04"
          title="Consistency"
          hint="How closely the apps you selected must match. Both modes keep native controls. This does not add or remove an app."
        >
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CONSISTENCY_OPTIONS.map((option) => (
              <li key={option.id}>
                <Card
                  selected={config.consistency === option.id}
                  onToggle={() => setConfig((current) => ({ ...current, consistency: option.id }))}
                  title={option.label}
                  flag={option.flag}
                  body={option.body}
                  meta={option.id === "adapted" ? "Default" : "No n/a"}
                  inputType="radio"
                  name="consistency"
                />
              </li>
            ))}
          </ul>
        </Section>

        <Section
          index="05"
          title="Runner and setup"
          hint="npm create geeknative and npx geeknative create run the same command. The extra -- after the folder is how npm forwards flags."
        >
          <div role="radiogroup" aria-label="How to run create" className="inline-flex rounded-full bg-mist p-1 ring-1 ring-inset ring-line">
            {(
              [
                ["npm", "npm create"],
                ["npx", "npx"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={config.runner === id}
                onClick={() => setConfig((current) => ({ ...current, runner: id }))}
                className={`rounded-full px-4 py-2 text-[14px] font-medium tracking-[-0.01em] transition-colors ${
                  config.runner === id ? "bg-ink text-white" : "text-ink/70 hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <ul className="mt-6 grid grid-cols-1 gap-3">
            <li>
              <ToggleRow
                checked={config.install}
                onChange={(install) => setConfig((current) => ({ ...current, install }))}
                title="Install npm dependencies"
                body="Runs npm install after the project is written. Turn this off to pass --no-install."
              />
            </li>
            <li>
              <ToggleRow
                checked={config.git}
                onChange={(git) => setConfig((current) => ({ ...current, git }))}
                title="Initialize a git repository"
                body="Runs git init and a first commit. Turn this off to pass --no-git."
              />
            </li>
          </ul>
        </Section>
      </div>

      <div className="xl:col-span-5">
        <div className="xl:sticky xl:top-28">
          <div className="overflow-hidden rounded-[16px] bg-ink text-white">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div role="tablist" aria-label="Command runner" className="flex items-center gap-1">
                {(
                  [
                    ["npm", "npm"],
                    ["npx", "npx"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={config.runner === id}
                    onClick={() => setConfig((current) => ({ ...current, runner: id }))}
                    className={`label rounded-full px-3 py-1.5 ${config.runner === id ? "bg-white text-ink" : "text-white/55 hover:text-white"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={reset} className="label rounded-full px-3 py-1.5 text-white/55 hover:text-white">
                  Reset
                </button>
                <button
                  type="button"
                  onClick={copy}
                  disabled={!valid}
                  aria-live="polite"
                  className="label rounded-full bg-white px-3.5 py-1.5 text-ink hover:bg-brand hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <pre className="overflow-x-auto px-5 py-5 font-mono text-[12.5px] leading-[1.7] text-white/90 [scrollbar-width:thin]">
              <code>{command.script}</code>
            </pre>
            <div className="border-t border-white/10 px-5 py-4 font-mono text-[12.5px] leading-[1.7] text-white/55">
              {steps.map((step) => (
                <p key={step.command}>
                  {step.command}
                  {step.hint ? <span className="text-white/35"> {`# ${step.hint}`}</span> : null}
                </p>
              ))}
            </div>
          </div>
          {!valid ? (
            <p className="mt-3 text-[13px] text-brand">Fix the fields above before copying. The command is not valid yet.</p>
          ) : (
            <p className="mt-3 text-[13px] leading-[1.5] text-ink/55">
              --platforms and --logic are always set, so a terminal runs this without asking.
            </p>
          )}

          <div className="mt-6">
            <div role="tablist" aria-label="Project preview" className="flex gap-6 border-b border-line">
              {(
                [
                  ["app", "contracts/app.json"],
                  ["layout", "Project layout"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={preview === id}
                  onClick={() => setPreview(id)}
                  className={`relative -mb-px pb-3 text-[15px] font-[640] tracking-[-0.02em] wide ${preview === id ? "text-ink" : "text-ink/45 hover:text-ink/75"}`}
                >
                  {label}
                  <span className={`absolute inset-x-0 bottom-0 h-[2px] bg-brand ${preview === id ? "scale-x-100" : "scale-x-0"} origin-left transition-transform duration-500 ease-[var(--ease-expo)]`} />
                </button>
              ))}
            </div>
            {preview === "app" ? (
              <CodePane title="contracts/app.json" label="create writes" code={buildAppJsonPreview(config).trimEnd()} className="mt-4" />
            ) : (
              <LayoutPreview config={config} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ index, title, hint, children }: { index: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-10 first:border-t-0 first:pt-0">
      <p className="label text-brand">{index}</p>
      <h2 className="mt-3 text-[clamp(1.45rem,1rem+1vw,1.85rem)] font-[720] leading-[1.08] tracking-[-0.03em] wide">{title}</h2>
      <p className="mt-3 max-w-[40rem] text-[15px] leading-[1.6] text-ink/65">{hint}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  flag,
  error,
  className = "",
  children,
}: {
  label: string;
  htmlFor: string;
  flag?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] font-medium tracking-[-0.01em]">{label}</span>
        {flag ? <span className="label text-muted">{flag}</span> : null}
      </label>
      {children}
      {error ? <p className="mt-2 text-[13px] text-brand">{error}</p> : null}
    </div>
  );
}

function Card({
  selected,
  onToggle,
  title,
  flag,
  body,
  meta,
  inputType,
  name,
}: {
  selected: boolean;
  onToggle: () => void;
  title: string;
  flag: string;
  body: string;
  meta: string;
  inputType: "checkbox" | "radio";
  name: string;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-4 rounded-[14px] p-4 ring-1 ring-inset transition-colors focus-within:ring-brand sm:p-5 ${
        selected ? "bg-white ring-ink" : "bg-mist ring-line hover:ring-line-strong"
      }`}
    >
      <input type={inputType} name={name} checked={selected} onChange={onToggle} className="mt-1 size-4 shrink-0 accent-brand" />
      <span className="min-w-0">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-[1.05rem] font-[680] tracking-[-0.02em] wide">{title}</span>
          <span className="label text-muted">{flag}</span>
        </span>
        <span className="mt-2 block text-[14.5px] leading-[1.55] text-ink/70">{body}</span>
        <span className="label mt-3 block text-ink/45">{meta}</span>
      </span>
    </label>
  );
}

function ToggleRow({ checked, onChange, title, body }: { checked: boolean; onChange: (checked: boolean) => void; title: string; body: string }) {
  return (
    <label className={`flex cursor-pointer gap-4 rounded-[14px] p-4 ring-1 ring-inset transition-colors focus-within:ring-brand sm:p-5 ${checked ? "bg-white ring-ink" : "bg-mist ring-line"}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-1 size-4 shrink-0 accent-brand" />
      <span>
        <span className="block text-[1.05rem] font-[680] tracking-[-0.02em] wide">{title}</span>
        <span className="mt-2 block text-[14.5px] leading-[1.55] text-ink/70">{body}</span>
      </span>
    </label>
  );
}

function LayoutPreview({ config }: { config: CreateConfig }) {
  const rows = projectLayout(config);
  const tools = toolchainNotes(config);
  return (
    <div className="mt-4 overflow-hidden rounded-[14px] bg-mist ring-1 ring-inset ring-line">
      <p className="label border-b border-line px-4 py-3 text-muted">What create keeps</p>
      <ul>
        {rows.map((row) => (
          <li key={row.path} className="grid grid-cols-1 gap-1 border-b border-line px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-4">
            <span className={`font-mono text-[12.5px] ${row.kept ? "text-ink" : "text-ink/35 line-through"}`}>{row.path}</span>
            <span className={`text-[13px] sm:text-right ${row.kept ? "text-ink/60" : "text-ink/35"}`}>{row.detail}</span>
          </li>
        ))}
      </ul>
      <div className="border-t border-line px-4 py-4">
        <p className="label text-muted">Toolchains</p>
        <ul className="mt-3 space-y-2">
          {tools.map((tool) => (
            <li key={tool} className="text-[14.5px] leading-[1.5] text-ink/75">
              {tool}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
