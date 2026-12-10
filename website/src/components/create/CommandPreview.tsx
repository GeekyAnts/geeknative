"use client";

import { useState } from "react";
import type {
  BuiltCommandFlag,
  BuiltCreateCommand,
  CreateSectionId,
  RunnerMode,
} from "@/lib/create-command";

interface CommandPreviewProps {
  command: BuiltCreateCommand;
  steps: { command: string; hint?: string }[];
  valid: boolean;
  isDefault: boolean;
  copied: boolean;
  highlightedSection: CreateSectionId | null;
  onRunnerChange: (runner: RunnerMode) => void;
  onCopy: (mode: "script" | "line") => void;
  onReset: () => void;
}

export function CommandPreview({
  command,
  steps,
  valid,
  isDefault,
  copied,
  highlightedSection,
  onRunnerChange,
  onCopy,
  onReset,
}: CommandPreviewProps) {
  const [format, setFormat] = useState<"script" | "line">("script");
  const [showFlagGuide, setShowFlagGuide] = useState(false);

  const modifiedCount = command.flags.filter((flag) => flag.isModified).length;

  return (
    <div>
      <div className="overflow-hidden rounded-[16px] bg-ink text-white shadow-[0_24px_48px_-24px_rgb(11_11_11/0.45)] ring-1 ring-inset ring-white/10">
        {/* Top bar: Live badge + runner switcher + actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden
                className={`size-2 rounded-full ${valid ? "bg-brand" : "bg-white/35"}`}
              />
              <span className="label text-white/80">Live CLI</span>
            </span>

            <div
              role="tablist"
              aria-label="Command runner"
              className="flex items-center rounded-full bg-white/[0.07] p-0.5 ring-1 ring-inset ring-white/10"
            >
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
                  aria-selected={command.runner === id}
                  onClick={() => onRunnerChange(id)}
                  className={`label rounded-full px-2.5 py-1 transition-colors ${
                    command.runner === id
                      ? "bg-white text-ink"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFormat((prev) => (prev === "script" ? "line" : "script"))}
              title={format === "script" ? "Switch to single-line command" : "Switch to multi-line command"}
              className="label rounded-full px-2.5 py-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
            >
              {format === "script" ? "1-line" : "Wrap"}
            </button>
            {!isDefault ? (
              <button
                type="button"
                onClick={onReset}
                className="label rounded-full px-2.5 py-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onCopy(format)}
              disabled={!valid}
              aria-live="polite"
              className={`label inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                copied
                  ? "bg-brand text-white"
                  : "bg-white text-ink hover:bg-brand hover:text-white"
              }`}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>

        {/* Syntax-highlighted command output */}
        {format === "script" ? (
          <pre className="overflow-x-auto px-5 py-5 font-mono text-[12.5px] leading-[1.78] text-white/90 [scrollbar-width:thin]">
            <code>
              <CommandHeadTokens runner={command.runner} quotedFolder={command.quotedFolder} trailingBackslash />
              {"\n"}
              {command.flags.map((item, index) => {
                const isLast = index === command.flags.length - 1;
                const activePulse = highlightedSection === item.section;
                return (
                  <span key={item.key} className="block">
                    {"  "}
                    <FlagToken item={item} activePulse={activePulse} />
                    {!isLast ? <span className="select-none text-white/30">{" \\"}</span> : null}
                  </span>
                );
              })}
            </code>
          </pre>
        ) : (
          <pre className="overflow-x-auto whitespace-nowrap px-5 py-5 font-mono text-[12.5px] leading-[1.78] text-white/90 [scrollbar-width:thin]">
            <code>
              <CommandHeadTokens runner={command.runner} quotedFolder={command.quotedFolder} trailingBackslash={false} />
              {command.flags.map((item) => (
                <span key={item.key}>
                  {" "}
                  <FlagToken item={item} activePulse={highlightedSection === item.section} />
                </span>
              ))}
            </code>
          </pre>
        )}

        {/* Flag explanation disclosure */}
        <div className="border-t border-white/10 bg-white/[0.02]">
          <button
            type="button"
            aria-expanded={showFlagGuide}
            onClick={() => setShowFlagGuide((open) => !open)}
            className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
          >
            <span className="label flex items-center gap-2 text-white/60">
              <span>Generated flags ({command.flags.length})</span>
              {modifiedCount > 0 ? (
                <span className="rounded-full bg-brand/25 px-2 py-0.5 text-[10px] text-[#ff9aa2]">
                  {modifiedCount} customized
                </span>
              ) : null}
            </span>
            <span className="label text-white/45">{showFlagGuide ? "Hide" : "Explain"}</span>
          </button>

          {showFlagGuide ? (
            <ul className="space-y-2 border-t border-white/10 px-5 py-3.5 text-[12.5px] leading-[1.5]">
              {command.runner === "npm" ? (
                <li className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3">
                  <code className="font-mono text-[12px] text-white/55">--</code>
                  <span className="text-white/55">Tells npm create to forward the flags below to geeknative.</span>
                </li>
              ) : null}
              {command.flags.map((item) => (
                <li
                  key={item.key}
                  className="grid grid-cols-1 gap-y-0.5 sm:grid-cols-[minmax(8.5rem,auto)_minmax(0,1fr)] sm:items-baseline sm:gap-x-3"
                >
                  <code
                    className={`font-mono text-[12px] ${
                      item.isModified ? "text-[#ff9aa2]" : "text-white/80"
                    }`}
                  >
                    {item.raw}
                  </code>
                  <span className="text-white/60">{item.summary}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Next steps terminal block */}
        <div className="border-t border-white/10 px-5 py-3.5 font-mono text-[12px] leading-[1.7] text-white/60">
          <p className="label mb-1.5 text-[10px] text-white/35">Then run</p>
          {steps.map((step) => (
            <p key={step.command}>
              <span className="select-none text-white/30">$ </span>
              <span className="text-white/80">{step.command}</span>
              {step.hint ? <span className="text-white/35">{` # ${step.hint}`}</span> : null}
            </p>
          ))}
        </div>
      </div>

      {!valid ? (
        <p role="alert" className="mt-3 text-[13px] font-medium text-brand">
          Fix the highlighted validation errors before copying the command.
        </p>
      ) : (
        <p className="mt-3 text-[13px] leading-[1.5] text-ink/55">
          Passes --platforms and --logic explicitly so your terminal runs immediately without prompts.
        </p>
      )}
    </div>
  );
}

function CommandHeadTokens({
  runner,
  quotedFolder,
  trailingBackslash,
}: {
  runner: RunnerMode;
  quotedFolder: string;
  trailingBackslash: boolean;
}) {
  return (
    <>
      <span className="select-none text-brand">$ </span>
      {runner === "npm" ? (
        <>
          <span className="font-semibold text-white">npm create</span>{" "}
          <span className="text-white/90">geeknative@latest</span>{" "}
          <span className="font-medium text-[#ffb4ba]">{quotedFolder}</span>{" "}
          <span className="text-white/45">--</span>
        </>
      ) : (
        <>
          <span className="font-semibold text-white">npx</span>{" "}
          <span className="text-white/90">geeknative@latest</span>{" "}
          <span className="font-semibold text-white">create</span>{" "}
          <span className="font-medium text-[#ffb4ba]">{quotedFolder}</span>
        </>
      )}
      {trailingBackslash ? <span className="select-none text-white/30">{" \\"}</span> : null}
    </>
  );
}

function FlagToken({ item, activePulse }: { item: BuiltCommandFlag; activePulse: boolean }) {
  const pillClass = activePulse
    ? "rounded-[5px] bg-brand/30 px-1.5 py-0.5 ring-1 ring-inset ring-brand/60 transition-colors duration-300"
    : item.isModified
      ? "rounded-[5px] bg-white/[0.09] px-1.5 py-0.5 ring-1 ring-inset ring-white/20 transition-colors duration-300"
      : "transition-colors duration-300";

  return (
    <span className={pillClass}>
      <span className={item.isModified ? "text-white" : "text-white/70"}>{item.flag}</span>
      {item.quotedValue !== undefined ? (
        <>
          {" "}
          <span className={item.isModified ? "font-medium text-[#ff9aa2]" : "text-white/95"}>
            {item.quotedValue}
          </span>
        </>
      ) : null}
    </span>
  );
}

export function MobileCommandBar({
  command,
  valid,
  copied,
  onCopy,
  onJumpToPreview,
}: {
  command: BuiltCreateCommand;
  valid: boolean;
  copied: boolean;
  onCopy: () => void;
  onJumpToPreview: () => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-4 py-3 backdrop-blur-md xl:hidden">
      <div className="mx-auto flex max-w-[1480px] items-center gap-2.5">
        <button
          type="button"
          onClick={onJumpToPreview}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-left text-white ring-1 ring-inset ring-ink"
          aria-label="Jump to full command and project preview"
        >
          <span aria-hidden className="font-mono text-[12px] text-brand">
            $
          </span>
          <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-white/90">
            {command.line}
          </code>
          <span className="label shrink-0 text-[10px] text-white/55">Preview</span>
        </button>
        <button
          type="button"
          onClick={onCopy}
          disabled={!valid}
          aria-live="polite"
          className={`label inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
            copied ? "bg-brand text-white" : "bg-mist text-ink ring-1 ring-inset ring-line-strong hover:bg-ink hover:text-white"
          }`}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.5A1 1 0 0 0 9.5 2.5h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M3 8.5l3.2 3.2L13 4.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
