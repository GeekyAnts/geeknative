"use client";

import { useMemo, useState } from "react";
import {
  buildProjectTree,
  toolchainNotes,
  type CreateConfig,
  type ProjectTreeNode,
  type TreeBadge,
} from "@/lib/create-command";

function collectFolderIds(node: ProjectTreeNode, onlyDefaultOpen = false): string[] {
  const out: string[] = [];
  if (node.kind === "folder" && node.children?.length) {
    if (!onlyDefaultOpen || node.defaultOpen) {
      out.push(node.id);
    }
    for (const child of node.children) {
      out.push(...collectFolderIds(child, onlyDefaultOpen));
    }
  }
  return out;
}

const BADGE_STYLES: Record<TreeBadge, { text: string; cls: string }> = {
  generated: { text: "gen", cls: "bg-white text-ink/65 ring-line" },
  rust: { text: "rust", cls: "bg-brand/10 text-brand ring-brand/25" },
  agent: { text: "agent", cls: "bg-white text-ink/70 ring-line" },
  setup: { text: "setup", cls: "bg-white text-ink/55 ring-line" },
};

export function ProjectTreePreview({ config }: { config: CreateConfig }) {
  const tree = useMemo(() => buildProjectTree(config), [config]);
  const tools = useMemo(() => toolchainNotes(config), [config]);

  const defaultOpenIds = useMemo(() => new Set(collectFolderIds(tree, true)), [tree]);
  const allFolderIds = useMemo(() => collectFolderIds(tree, false), [tree]);

  // Track explicit user overrides so newly added platform/logic folders respect their defaults.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  const isExpanded = (id: string) => {
    if (id in overrides) return overrides[id];
    return defaultOpenIds.has(id);
  };

  const toggleFolder = (id: string) => {
    setOverrides((current) => ({
      ...current,
      [id]: !isExpanded(id),
    }));
  };

  const allExpanded = allFolderIds.every((id) => isExpanded(id));

  const toggleExpandAll = () => {
    const nextValue = !allExpanded;
    const next: Record<string, boolean> = {};
    for (const id of allFolderIds) {
      next[id] = nextValue;
    }
    next.root = true;
    setOverrides(next);
  };

  return (
    <div className="mt-4 overflow-hidden rounded-[14px] bg-mist ring-1 ring-inset ring-line">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-[12.5px] font-medium text-ink">{tree.name}</p>
          {tree.detail ? <p className="label mt-0.5 text-[10.5px] text-muted">{tree.detail}</p> : null}
        </div>
        <button
          type="button"
          onClick={toggleExpandAll}
          className="label shrink-0 rounded-full bg-white px-3 py-1 text-ink/70 ring-1 ring-inset ring-line transition-colors hover:text-ink hover:ring-ink"
        >
          {allExpanded ? "Collapse" : "Expand all"}
        </button>
      </div>

      <div className="max-h-[26rem] overflow-y-auto px-2 py-2.5 [scrollbar-width:thin]">
        <ul role="tree" aria-label="Generated project files" className="space-y-0.5">
          {(tree.children ?? []).map((child) => (
            <TreeNodeRow
              key={child.id}
              node={child}
              depth={0}
              isExpanded={isExpanded}
              onToggle={toggleFolder}
            />
          ))}
        </ul>
      </div>

      <div className="border-t border-line bg-white/55 px-4 py-3.5">
        <p className="label text-muted">Required toolchains</p>
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {tools.map((tool) => (
            <li
              key={tool}
              className="rounded-full bg-white px-3 py-1 text-[12.5px] text-ink/75 ring-1 ring-inset ring-line"
            >
              {tool}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TreeNodeRow({
  node,
  depth,
  isExpanded,
  onToggle,
}: {
  node: ProjectTreeNode;
  depth: number;
  isExpanded: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  const expandable = node.kind === "folder" && Boolean(node.children?.length);
  const open = expandable ? isExpanded(node.id) : false;
  const indentPx = depth * 16 + 8;
  const badge = node.badge ? BADGE_STYLES[node.badge] : null;

  return (
    <li role="treeitem" aria-expanded={expandable ? open : undefined}>
      {expandable ? (
        <button
          type="button"
          onClick={() => onToggle(node.id)}
          style={{ paddingLeft: `${indentPx}px` }}
          className="group flex w-full items-center justify-between gap-2 rounded-[8px] py-1.5 pr-2.5 text-left transition-colors hover:bg-white/80"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ChevronIcon open={open} />
            <FolderIcon open={open} />
            <span className="truncate font-mono text-[12.5px] font-medium text-ink">{node.name}</span>
            {badge ? (
              <span className={`label rounded-full px-1.5 py-0.5 text-[9.5px] ring-1 ring-inset ${badge.cls}`}>
                {badge.text}
              </span>
            ) : null}
          </span>
          {node.detail ? (
            <span className="hidden shrink-0 truncate text-[12px] text-ink/50 sm:inline">{node.detail}</span>
          ) : null}
        </button>
      ) : (
        <div
          style={{ paddingLeft: `${indentPx + 18}px` }}
          className="flex items-center justify-between gap-2 rounded-[8px] py-1.5 pr-2.5"
        >
          <span className="flex min-w-0 items-center gap-2">
            {node.kind === "folder" ? <FolderIcon open={false} /> : <FileIcon />}
            <span className="truncate font-mono text-[12.5px] text-ink/85">{node.name}</span>
            {badge ? (
              <span className={`label rounded-full px-1.5 py-0.5 text-[9.5px] ring-1 ring-inset ${badge.cls}`}>
                {badge.text}
              </span>
            ) : null}
          </span>
          {node.detail ? (
            <span className="hidden shrink-0 truncate text-[12px] text-ink/45 sm:inline">{node.detail}</span>
          ) : null}
        </div>
      )}

      {expandable && open && node.children ? (
        <ul role="group" className="space-y-0.5">
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              isExpanded={isExpanded}
              onToggle={onToggle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className={`size-3.5 shrink-0 text-ink/45 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M6 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className={`size-3.5 shrink-0 ${open ? "text-brand" : "text-ink/55"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      <path
        d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.5h5.2A1.2 1.2 0 0 1 14 5.7v6.1a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-3.5 shrink-0 text-ink/40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      <path d="M4 2.5h5.2L12.5 5.8v7.7a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
      <path d="M9 2.5V6h3.5" strokeLinejoin="round" />
    </svg>
  );
}
