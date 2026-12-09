"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CommandPreview, MobileCommandBar } from "@/components/create/CommandPreview";
import { ProjectTreePreview } from "@/components/create/ProjectTreePreview";
import { CodePane } from "@/components/ui/Code";
import {
  BUILDER_SECTIONS,
  CONSISTENCY_OPTIONS,
  DEFAULT_CREATE_CONFIG,
  LOGIC_OPTIONS,
  PLATFORM_IDS,
  PLATFORM_OPTIONS,
  SETUP_OPTIONS,
  buildAppJsonPreview,
  buildCreateCommand,
  createConfigValid,
  derivedIdentity,
  followUpCommands,
  parseCreateSearch,
  serializeCreateQuery,
  validateCreateConfig,
  type ConsistencyOptionMeta,
  type CreateConfig,
  type CreateSectionId,
  type LogicOptionMeta,
  type PlatformId,
  type PlatformOptionMeta,
  type SetupOptionMeta,
} from "@/lib/create-command";

const inputBaseClass =
  "mt-2 w-full rounded-[12px] bg-white px-4 py-3 text-[15px] tracking-[-0.01em] ring-1 ring-inset outline-none transition-shadow";

function fieldRingClass(hasError: boolean): string {
  return hasError ? "ring-brand focus:ring-2 focus:ring-brand" : "ring-line focus:ring-2 focus:ring-ink";
}

export function CreateConfigurator() {
  const [config, setConfig] = useState<CreateConfig>({
    ...DEFAULT_CREATE_CONFIG,
    platforms: [...DEFAULT_CREATE_CONFIG.platforms],
  });
  const [nameTouched, setNameTouched] = useState(false);
  const [idTouched, setIdTouched] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<"tree" | "app">("tree");
  const [activeSection, setActiveSection] = useState<CreateSectionId>("project");
  const [highlightedSection, setHighlightedSection] = useState<CreateSectionId | null>(null);
  const [platformGuardNotice, setPlatformGuardNotice] = useState(false);

  const pulseTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const guardTimerRef = useRef<number | null>(null);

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

  // Observe sections to highlight active step in the section navigation bar.
  useEffect(() => {
    const elements = BUILDER_SECTIONS.map((s) => document.getElementById(`section-${s.id}`)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (!elements.length) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const sectionId = visible[0].target.id.replace("section-", "") as CreateSectionId;
          setActiveSection(sectionId);
        }
      },
      { rootMargin: "-140px 0px -55% 0px", threshold: [0, 0.25] },
    );

    for (const el of elements) io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (guardTimerRef.current) window.clearTimeout(guardTimerRef.current);
    };
  }, []);

  const flashSection = (section: CreateSectionId) => {
    setHighlightedSection(section);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setHighlightedSection(null), 900);
  };

  const derived = derivedIdentity(config.folder || DEFAULT_CREATE_CONFIG.folder);
  const errors = validateCreateConfig(config);
  const valid = createConfigValid(errors);
  const command = buildCreateCommand(config);
  const steps = followUpCommands(config);
  const omitted = PLATFORM_OPTIONS.filter((option) => !config.platforms.includes(option.id));
  const isDefault = serializeCreateQuery(config) === "";

  const setFolder = (folder: string) => {
    flashSection("project");
    setConfig((current) => {
      const nextDerived = derivedIdentity(folder);
      return {
        ...current,
        folder,
        name: nameTouched ? current.name : nextDerived.name,
        id: idTouched ? current.id : nextDerived.id,
      };
    });
  };

  const resetNameToAuto = () => {
    setNameTouched(false);
    flashSection("project");
    setConfig((current) => ({ ...current, name: derivedIdentity(current.folder).name }));
  };

  const resetIdToAuto = () => {
    setIdTouched(false);
    flashSection("project");
    setConfig((current) => ({ ...current, id: derivedIdentity(current.folder).id }));
  };

  const togglePlatform = (id: PlatformId) => {
    const selected = config.platforms.includes(id);
    if (selected && config.platforms.length === 1) {
      setPlatformGuardNotice(true);
      if (guardTimerRef.current) window.clearTimeout(guardTimerRef.current);
      guardTimerRef.current = window.setTimeout(() => setPlatformGuardNotice(false), 3200);
      return;
    }
    setPlatformGuardNotice(false);
    flashSection("platforms");
    setConfig((current) => {
      const currentlySelected = current.platforms.includes(id);
      const next = currentlySelected
        ? current.platforms.filter((platform) => platform !== id)
        : [...current.platforms, id];
      return { ...current, platforms: PLATFORM_IDS.filter((platform) => next.includes(platform)) };
    });
  };

  const reset = () => {
    setConfig({ ...DEFAULT_CREATE_CONFIG, platforms: [...DEFAULT_CREATE_CONFIG.platforms] });
    setNameTouched(false);
    setIdTouched(false);
    setPlatformGuardNotice(false);
    setCopied(false);
  };

  const copyCommand = async (mode: "script" | "line" = "script") => {
    if (!valid) return;
    try {
      await navigator.clipboard.writeText(mode === "line" ? command.line : command.script);
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const scrollToSection = (id: CreateSectionId) => {
    setActiveSection(id);
    const target = document.getElementById(`section-${id}`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const jumpToPreview = () => {
    const target = document.getElementById("live-preview");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="pb-16 xl:pb-0">
      {/* Compact sticky section navigation bar */}
      <nav
        aria-label="Configuration sections"
        className="sticky top-16 z-30 -mx-5 border-b border-line bg-paper/90 px-5 py-3 backdrop-blur-md sm:-mx-8 sm:px-8 lg:top-[72px] lg:-mx-12 lg:px-12"
      >
        <div className="flex items-center justify-between gap-4">
          <ol className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {BUILDER_SECTIONS.map((section) => {
              const active = activeSection === section.id;
              const sectionHasError =
                (section.id === "project" && Boolean(errors.folder || errors.name || errors.id)) ||
                (section.id === "platforms" && Boolean(errors.platforms));
              return (
                <li key={section.id} className="shrink-0">
                  <button
                    type="button"
                    aria-current={active ? "location" : undefined}
                    onClick={() => scrollToSection(section.id)}
                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium tracking-[-0.01em] transition-colors ${
                      active
                        ? "bg-ink text-white"
                        : "bg-mist text-ink/70 ring-1 ring-inset ring-line hover:text-ink"
                    }`}
                  >
                    <span
                      className={`label text-[10.5px] tabular-nums ${
                        sectionHasError ? "text-brand" : active ? "text-brand" : "text-muted"
                      }`}
                    >
                      {section.index}
                    </span>
                    <span>{section.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            <span className="label rounded-full bg-mist px-3 py-1.5 text-ink/65 ring-1 ring-inset ring-line">
              {config.platforms.length} {config.platforms.length === 1 ? "app" : "apps"} · {config.logic} · {config.consistency}
            </span>
          </div>
        </div>
      </nav>

      <div className="mt-10 grid grid-cols-1 gap-y-14 xl:mt-12 xl:grid-cols-12 xl:gap-x-10">
        {/* Left column: configuration sections */}
        <div className="xl:col-span-7">
          {/* 01 Project details */}
          <Section
            id="section-project"
            index="01"
            title="Project details"
            hint="Enter a folder name for your new workspace. Display name and bundle identifier follow the folder automatically unless you customize them."
          >
            <div className="space-y-5">
              <Field
                label="Project folder"
                htmlFor="create-folder"
                badge="positional"
                error={errors.folder}
                errorId="create-folder-error"
                helper={
                  !errors.folder ? (
                    <>
                      Creates <code className="text-[12.5px] text-ink">./{config.folder.trim() || "my-app"}</code> and names{" "}
                      <code className="text-[12.5px] text-ink">package.json</code>{" "}
                      <code className="text-[12.5px] text-ink">&quot;{derived.slug}&quot;</code>.
                    </>
                  ) : null
                }
              >
                <input
                  id="create-folder"
                  value={config.folder}
                  onChange={(event) => setFolder(event.target.value)}
                  placeholder="my-app"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={errors.folder ? true : undefined}
                  aria-describedby={errors.folder ? "create-folder-error" : undefined}
                  className={`${inputBaseClass} font-mono text-[14px] ${fieldRingClass(Boolean(errors.folder))}`}
                />
              </Field>

              <div className="rounded-[14px] bg-mist p-4 ring-1 ring-inset ring-line sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14px] font-[650] tracking-[-0.01em] text-ink wide">
                    Generated app identity
                  </p>
                  <span className="label text-[10.5px] text-muted">Written to contracts/app.json</span>
                </div>
                <p className="mt-1 text-[13.5px] leading-[1.5] text-ink/65">
                  Shared across every selected app by <code className="text-[12.5px] text-ink">make gen</code>. Edit either field to override the automatic value.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    label="Display name"
                    htmlFor="create-name"
                    badge="--name"
                    statusAction={
                      nameTouched ? (
                        <button
                          type="button"
                          onClick={resetNameToAuto}
                          className="label text-[10.5px] text-brand hover:underline"
                        >
                          Custom · Reset
                        </button>
                      ) : (
                        <span className="label rounded-full bg-white px-2 py-0.5 text-[10px] text-muted ring-1 ring-inset ring-line">
                          Auto
                        </span>
                      )
                    }
                    error={errors.name}
                    errorId="create-name-error"
                    helper={!errors.name ? "Shown on the home screen and browser tab." : null}
                  >
                    <input
                      id="create-name"
                      value={config.name}
                      onChange={(event) => {
                        setNameTouched(true);
                        flashSection("project");
                        setConfig((current) => ({ ...current, name: event.target.value }));
                      }}
                      aria-invalid={errors.name ? true : undefined}
                      aria-describedby={errors.name ? "create-name-error" : undefined}
                      className={`${inputBaseClass} ${fieldRingClass(Boolean(errors.name))}`}
                    />
                  </Field>

                  <Field
                    label="App ID"
                    htmlFor="create-id"
                    badge="--id"
                    statusAction={
                      idTouched ? (
                        <button
                          type="button"
                          onClick={resetIdToAuto}
                          className="label text-[10.5px] text-brand hover:underline"
                        >
                          Custom · Reset
                        </button>
                      ) : (
                        <span className="label rounded-full bg-white px-2 py-0.5 text-[10px] text-muted ring-1 ring-inset ring-line">
                          Auto
                        </span>
                      )
                    }
                    error={errors.id}
                    errorId="create-id-error"
                    helper={!errors.id ? "Sets iOS bundle ID and Android application ID." : null}
                  >
                    <input
                      id="create-id"
                      value={config.id}
                      onChange={(event) => {
                        setIdTouched(true);
                        flashSection("project");
                        setConfig((current) => ({ ...current, id: event.target.value }));
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={errors.id ? true : undefined}
                      aria-describedby={errors.id ? "create-id-error" : undefined}
                      className={`${inputBaseClass} font-mono text-[13px] ${fieldRingClass(Boolean(errors.id))}`}
                    />
                  </Field>
                </div>
              </div>
            </div>
          </Section>

          {/* 02 Platforms */}
          <Section
            id="section-platforms"
            index="02"
            title="Platforms"
            hint="Select the apps this project will maintain. Only selected app folders and subagents are scaffolded, and make check builds only those targets."
          >
            <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {PLATFORM_OPTIONS.map((option) => {
                const selected = config.platforms.includes(option.id);
                const isSoleSelected = selected && config.platforms.length === 1;
                return (
                  <li key={option.id} className="flex">
                    <PlatformCard
                      option={option}
                      selected={selected}
                      isSoleSelected={isSoleSelected}
                      onToggle={() => togglePlatform(option.id)}
                    />
                  </li>
                );
              })}
            </ul>

            {platformGuardNotice ? (
              <p role="status" className="mt-3 text-[13.5px] font-medium text-brand">
                Keep at least one platform selected. Select another platform first if you want to uncheck {PLATFORM_OPTIONS.find((p) => p.id === config.platforms[0])?.label}.
              </p>
            ) : null}
            {errors.platforms ? <p className="mt-3 text-[13.5px] text-brand">{errors.platforms}</p> : null}

            <div className="mt-4 rounded-[12px] bg-mist px-4 py-3 text-[14px] leading-[1.55] text-ink/70 ring-1 ring-inset ring-line">
              {omitted.length ? (
                <p>
                  Leaves out{" "}
                  <strong className="font-medium text-ink">
                    {omitted.map((option) => option.label).join(" and ")}
                  </strong>
                  . You can add {omitted.length === 1 ? "it" : "them"} later with{" "}
                  <code className="rounded bg-white px-1.5 py-0.5 text-[12.5px] text-ink ring-1 ring-inset ring-line">
                    npx geeknative add {omitted.map((option) => option.id).join(",")}
                  </code>
                  .
                </p>
              ) : (
                <p>
                  All three native apps (<code className="text-[12.5px] text-ink">apps/ios</code>,{" "}
                  <code className="text-[12.5px] text-ink">apps/android</code>, and{" "}
                  <code className="text-[12.5px] text-ink">apps/web</code>) are included. Uncheck any platform you do not plan to ship yet.
                </p>
              )}
            </div>
          </Section>

          {/* 03 Logic architecture */}
          <Section
            id="section-logic"
            index="03"
            title="Logic architecture"
            hint="Choose where business logic, view models, and state live. Both modes keep 100% native UI in SwiftUI, Jetpack Compose, and React."
          >
            <ul className="grid grid-cols-1 gap-3.5">
              {LOGIC_OPTIONS.map((option) => (
                <li key={option.id}>
                  <LogicCard
                    option={option}
                    selected={config.logic === option.id}
                    onSelect={() => {
                      flashSection("logic");
                      setConfig((current) => ({ ...current, logic: option.id }));
                    }}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[14px] leading-[1.6] text-ink/65">
              {LOGIC_OPTIONS.find((option) => option.id === config.logic)?.note} Switch anytime later with{" "}
              <code className="rounded bg-mist px-1.5 py-0.5 text-[12.5px] text-ink ring-1 ring-inset ring-line">
                npx geeknative logic {config.logic === "native" ? "shared" : "native"}
              </code>
              . Read more in{" "}
              <Link
                href="/docs/concepts/architecture/"
                className="text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
              >
                Architecture
              </Link>
              .
            </p>
          </Section>

          {/* 04 Consistency */}
          <Section
            id="section-consistency"
            index="04"
            title="Consistency"
            hint="Define how strictly features must match across your selected apps. Both modes use native platform controls."
          >
            <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {CONSISTENCY_OPTIONS.map((option) => (
                <li key={option.id} className="flex">
                  <ConsistencyCard
                    option={option}
                    selected={config.consistency === option.id}
                    onSelect={() => {
                      flashSection("consistency");
                      setConfig((current) => ({ ...current, consistency: option.id }));
                    }}
                  />
                </li>
              ))}
            </ul>
          </Section>

          {/* 05 Runner and setup */}
          <Section
            id="section-setup"
            index="05"
            title="Runner and setup"
            hint="Pick your preferred command runner and choose which local setup steps run right after the template files are generated."
          >
            <div className="rounded-[14px] bg-mist p-4 ring-1 ring-inset ring-line sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[14.5px] font-[660] tracking-[-0.01em] text-ink wide">Command runner</p>
                  <p className="mt-1 text-[13.5px] text-ink/65">
                    {config.runner === "npm"
                      ? "Uses npm create geeknative@latest and forwards flags after --."
                      : "Runs npx geeknative@latest create directly with no extra -- separator."}
                  </p>
                </div>
                <div
                  role="radiogroup"
                  aria-label="How to run create"
                  className="inline-flex rounded-full bg-white p-1 ring-1 ring-inset ring-line"
                >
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
                      onClick={() => {
                        flashSection("setup");
                        setConfig((current) => ({ ...current, runner: id }));
                      }}
                      className={`rounded-full px-4 py-1.5 text-[13.5px] font-medium tracking-[-0.01em] transition-colors ${
                        config.runner === id ? "bg-ink text-white" : "text-ink/70 hover:text-ink"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <ul className="mt-4 grid grid-cols-1 gap-3.5">
              {SETUP_OPTIONS.map((item) => {
                const checked = config[item.key];
                return (
                  <li key={item.key}>
                    <SetupToggleCard
                      option={item}
                      checked={checked}
                      onChange={(nextChecked) => {
                        flashSection("setup");
                        setConfig((current) => ({ ...current, [item.key]: nextChecked }));
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>

        {/* Right column: sticky CLI preview + collapsible project file explorer */}
        <div id="live-preview" className="scroll-mt-32 xl:col-span-5">
          <div className="xl:sticky xl:top-32">
            <CommandPreview
              command={command}
              steps={steps}
              valid={valid}
              isDefault={isDefault}
              copied={copied}
              highlightedSection={highlightedSection}
              onRunnerChange={(runner) => {
                flashSection("setup");
                setConfig((current) => ({ ...current, runner }));
              }}
              onCopy={copyCommand}
              onReset={reset}
            />

            <div className="mt-7">
              <div role="tablist" aria-label="Project preview" className="flex gap-6 border-b border-line">
                {(
                  [
                    ["tree", "Project structure"],
                    ["app", "contracts/app.json"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    id={`preview-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={preview === id}
                    aria-controls={`preview-panel-${id}`}
                    onClick={() => setPreview(id)}
                    className={`relative -mb-px pb-3 text-[15px] font-[640] tracking-[-0.02em] wide ${
                      preview === id ? "text-ink" : "text-ink/45 hover:text-ink/75"
                    }`}
                  >
                    {label}
                    <span
                      className={`absolute inset-x-0 bottom-0 h-[2px] bg-brand ${
                        preview === id ? "scale-x-100" : "scale-x-0"
                      } origin-left transition-transform duration-500 ease-[var(--ease-expo)]`}
                    />
                  </button>
                ))}
              </div>

              {preview === "tree" ? (
                <div id="preview-panel-tree" role="tabpanel" aria-labelledby="preview-tab-tree">
                  <ProjectTreePreview config={config} />
                </div>
              ) : (
                <div id="preview-panel-app" role="tabpanel" aria-labelledby="preview-tab-app">
                  <CodePane
                    title="contracts/app.json"
                    label="create writes"
                    code={buildAppJsonPreview(config).trimEnd()}
                    className="mt-4"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <MobileCommandBar
        command={command}
        valid={valid}
        copied={copied}
        onCopy={() => copyCommand("line")}
        onJumpToPreview={jumpToPreview}
      />
    </div>
  );
}

function Section({
  id,
  index,
  title,
  hint,
  children,
}: {
  id: string;
  index: string;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-32 border-t border-line py-10 first:border-t-0 first:pt-0"
    >
      <p className="label text-brand">{index}</p>
      <h2 className="mt-2.5 text-[clamp(1.45rem,1rem+1vw,1.85rem)] font-[720] leading-[1.08] tracking-[-0.03em] wide">
        {title}
      </h2>
      <p className="mt-2.5 max-w-[42rem] text-[15px] leading-[1.6] text-ink/65">{hint}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  badge,
  statusAction,
  error,
  errorId,
  helper,
  className = "",
  children,
}: {
  label: string;
  htmlFor: string;
  badge?: string;
  statusAction?: ReactNode;
  error?: string;
  errorId?: string;
  helper?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[14.5px] font-medium tracking-[-0.01em] text-ink">
          {label}
        </label>
        <div className="flex items-center gap-2">
          {statusAction}
          {badge ? <span className="label text-[10.5px] text-muted">{badge}</span> : null}
        </div>
      </div>
      {children}
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-[13px] text-brand">
          {error}
        </p>
      ) : helper ? (
        <p className="mt-2 text-[12.5px] leading-[1.5] text-ink/55">{helper}</p>
      ) : null}
    </div>
  );
}

function PlatformCard({
  option,
  selected,
  isSoleSelected,
  onToggle,
}: {
  option: PlatformOptionMeta;
  selected: boolean;
  isSoleSelected: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      className={`group relative flex w-full cursor-pointer flex-col justify-between rounded-[14px] p-4 ring-1 ring-inset transition-all focus-within:ring-2 focus-within:ring-brand sm:p-5 ${
        selected
          ? "bg-white ring-2 ring-ink shadow-[0_10px_24px_-18px_rgb(11_11_11/0.35)]"
          : "bg-mist/75 opacity-80 ring-line hover:opacity-100 hover:ring-line-strong"
      }`}
    >
      <input
        type="checkbox"
        name="platforms"
        checked={selected}
        onChange={onToggle}
        aria-label={`${option.label} (${option.stack})`}
        className="absolute inset-0 z-10 cursor-pointer opacity-0"
      />
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2.5">
            <SelectionCheck selected={selected} shape="square" />
            <span className="text-[1.08rem] font-[700] tracking-[-0.02em] text-ink wide">
              {option.label}
            </span>
          </span>
          <span
            className={`label rounded-full px-2 py-0.5 text-[10px] ${
              selected
                ? "bg-ink text-white"
                : "bg-white text-muted ring-1 ring-inset ring-line"
            }`}
          >
            {selected ? (isSoleSelected ? "Required" : "Included") : "Excluded"}
          </span>
        </div>

        <p className="mt-2 font-mono text-[11.5px] text-brand">{option.stack}</p>
        <p className="mt-2 text-[13.5px] leading-[1.5] text-ink/70">{option.body}</p>
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <div className="flex flex-wrap gap-1">
          {option.generates.map((path) => (
            <code
              key={path}
              className={`rounded px-1.5 py-0.5 text-[11px] ${
                selected ? "bg-mist text-ink/85" : "bg-white/70 text-ink/45 line-through"
              }`}
            >
              {path}
            </code>
          ))}
        </div>
        <p className="label mt-2.5 text-[10px] text-ink/45">{option.needs}</p>
      </div>
    </label>
  );
}

function LogicCard({
  option,
  selected,
  onSelect,
}: {
  option: LogicOptionMeta;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={`relative block cursor-pointer rounded-[14px] p-4 ring-1 ring-inset transition-all focus-within:ring-2 focus-within:ring-brand sm:p-5 ${
        selected
          ? "bg-white ring-2 ring-ink shadow-[0_10px_24px_-18px_rgb(11_11_11/0.35)]"
          : "bg-mist/80 ring-line hover:ring-line-strong"
      }`}
    >
      <input
        type="radio"
        name="logic"
        checked={selected}
        onChange={onSelect}
        aria-label={`${option.label} (${option.flag})`}
        className="absolute inset-0 z-10 cursor-pointer opacity-0"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-3">
          <SelectionCheck selected={selected} shape="circle" />
          <span className="text-[1.08rem] font-[700] tracking-[-0.02em] text-ink wide">
            {option.label}
          </span>
          <span
            className={`label rounded-full px-2.5 py-0.5 text-[10px] ring-1 ring-inset ${
              option.id === "shared"
                ? "bg-brand/10 text-brand ring-brand/25"
                : "bg-mist text-ink/65 ring-line"
            }`}
          >
            {option.badge}
          </span>
        </span>
        <code className="label text-muted">{option.flag}</code>
      </div>

      <p className="mt-2.5 pl-7 text-[14.5px] leading-[1.55] text-ink/75">{option.body}</p>

      <dl className="mt-4 grid grid-cols-1 gap-2.5 rounded-[10px] bg-mist/90 p-3.5 text-[13px] ring-1 ring-inset ring-line sm:ml-7 sm:grid-cols-3 sm:gap-4">
        <div>
          <dt className="label text-[10px] text-muted">Where logic lives</dt>
          <dd className="mt-1 text-ink/85">{option.whereLogicLives}</dd>
        </div>
        <div>
          <dt className="label text-[10px] text-muted">Generated files</dt>
          <dd className="mt-1 text-ink/85">{option.generatedFiles}</dd>
        </div>
        <div>
          <dt className="label text-[10px] text-muted">Toolchain</dt>
          <dd className={`mt-1 ${option.id === "shared" ? "font-medium text-ink" : "text-ink/85"}`}>
            {option.requirements}
          </dd>
        </div>
      </dl>
    </label>
  );
}

function ConsistencyCard({
  option,
  selected,
  onSelect,
}: {
  option: ConsistencyOptionMeta;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={`relative flex w-full cursor-pointer flex-col justify-between rounded-[14px] p-4 ring-1 ring-inset transition-all focus-within:ring-2 focus-within:ring-brand sm:p-5 ${
        selected
          ? "bg-white ring-2 ring-ink shadow-[0_10px_24px_-18px_rgb(11_11_11/0.35)]"
          : "bg-mist/80 ring-line hover:ring-line-strong"
      }`}
    >
      <input
        type="radio"
        name="consistency"
        checked={selected}
        onChange={onSelect}
        aria-label={`${option.label} (${option.flag})`}
        className="absolute inset-0 z-10 cursor-pointer opacity-0"
      />
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2.5">
            <SelectionCheck selected={selected} shape="circle" />
            <span className="text-[1.08rem] font-[700] tracking-[-0.02em] text-ink wide">
              {option.label}
            </span>
          </span>
          <span className="label rounded-full bg-mist px-2 py-0.5 text-[10px] text-ink/60 ring-1 ring-inset ring-line">
            {option.badge}
          </span>
        </div>

        <code className="label mt-2 block pl-7 text-[10.5px] text-muted">{option.flag}</code>
        <p className="mt-2.5 text-[14px] leading-[1.55] text-ink/75">{option.body}</p>
      </div>

      <dl className="mt-4 space-y-2 border-t border-line pt-3 text-[13px]">
        <div>
          <dt className="label text-[10px] text-muted">Feature specs</dt>
          <dd className="mt-0.5 text-ink/80">{option.specRule}</dd>
        </div>
        <div>
          <dt className="label text-[10px] text-muted">Lint check</dt>
          <dd className="mt-0.5 text-ink/80">{option.lintBehavior}</dd>
        </div>
      </dl>
    </label>
  );
}

function SetupToggleCard({
  option,
  checked,
  onChange,
}: {
  option: SetupOptionMeta;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`relative flex cursor-pointer items-start justify-between gap-4 rounded-[14px] p-4 ring-1 ring-inset transition-all focus-within:ring-2 focus-within:ring-brand sm:p-5 ${
        checked ? "bg-white ring-ink" : "bg-mist/80 ring-line hover:ring-line-strong"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={option.title}
        className="absolute inset-0 z-10 cursor-pointer opacity-0"
      />
      <span className="flex items-start gap-3">
        <span className="mt-0.5">
          <SelectionCheck selected={checked} shape="square" />
        </span>
        <span>
          <span className="block text-[1.02rem] font-[680] tracking-[-0.02em] text-ink wide">
            {option.title}
          </span>
          <span className="mt-1.5 block text-[14px] leading-[1.55] text-ink/70">
            {checked ? option.enabledBody : option.disabledBody}
          </span>
        </span>
      </span>

      <code
        className={`label shrink-0 rounded-full px-2.5 py-1 text-[10.5px] ring-1 ring-inset ${
          checked
            ? "bg-mist text-muted ring-line"
            : "bg-brand/10 text-brand ring-brand/25"
        }`}
      >
        {checked ? option.enabledBadge : option.disabledFlag}
      </code>
    </label>
  );
}

function SelectionCheck({
  selected,
  shape,
}: {
  selected: boolean;
  shape: "square" | "circle";
}) {
  const radius = shape === "circle" ? "rounded-full" : "rounded-[5px]";
  return (
    <span
      aria-hidden
      className={`inline-flex size-[18px] shrink-0 items-center justify-center transition-colors ${radius} ${
        selected
          ? "bg-brand text-white"
          : "bg-white ring-1 ring-inset ring-line-strong"
      }`}
    >
      {selected ? (
        shape === "circle" ? (
          <span className="size-2 rounded-full bg-white" />
        ) : (
          <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.2 6.2l2.5 2.5L9.8 3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )
      ) : null}
    </span>
  );
}
