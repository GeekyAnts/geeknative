"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Logo } from "@/components/brand/Logo";
import { Arrow, Button, wrap } from "@/components/ui/primitives";
import { hireUrl, links, nav } from "@/content/site";

export function GitHubIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function Nav({ solid = false }: { solid?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const mq = matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) setOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);

    const pageContent = document.getElementById("site-content");

    if (open) {
      document.documentElement.dataset.navOpen = "1";
      document.documentElement.style.overflow = "hidden";
      pageContent?.setAttribute("inert", "");
      pageContent?.setAttribute("aria-hidden", "true");
    } else {
      delete document.documentElement.dataset.navOpen;
      document.documentElement.style.overflow = "";
      pageContent?.removeAttribute("inert");
      pageContent?.removeAttribute("aria-hidden");
    }

    return () => {
      window.removeEventListener("keydown", onKey);
      delete document.documentElement.dataset.navOpen;
      document.documentElement.style.overflow = "";
      pageContent?.removeAttribute("inert");
      pageContent?.removeAttribute("aria-hidden");
    };
  }, [open]);

  const barFilled = solid || scrolled;
  const headerSurface = open
    ? "bg-paper shadow-[0_1px_0_var(--color-line)]"
    : barFilled
      ? "bg-white/85 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl"
      : "bg-transparent";

  const mobileMenu =
    mounted && open
      ? createPortal(
          <div
            id="mobile-menu-root"
            role="dialog"
            aria-modal="true"
            aria-label="Site menu"
            className="fixed inset-x-0 bottom-0 top-16 z-[60] bg-paper lg:hidden"
          >
            <nav id="mobile-menu" aria-label="Mobile" className={`${wrap} flex h-full flex-col pb-10 pt-6`}>
              <ul className="border-t border-line">
                {nav.map((item, i) => (
                  <li key={item.label} className="border-b border-line">
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between py-5 text-[1.75rem] font-semibold tracking-[-0.03em] wide"
                    >
                      <span>{item.label}</span>
                      <span className="label text-faint">0{i + 1}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-auto space-y-6">
                <Button href="/docs/start-here/quick-start/" className="w-full justify-between">
                  Get started
                </Button>
                <Button href={hireUrl("nav-mobile")} tone="ghost" className="w-full justify-between">
                  Talk to the team
                </Button>
                <a href={links.github} className="flex items-center justify-between text-lg">
                  GitHub <Arrow direction="up-right" />
                </a>
              </div>
            </nav>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 transition-[background-color,box-shadow,backdrop-filter] duration-500 ${open ? "z-[62] isolate" : "z-50"} ${headerSurface}`}
      >
        <div className={`${wrap} relative z-[1] flex h-16 items-center justify-between gap-6 lg:h-[72px]`}>
          <Link
            href="/"
            className="relative -m-2 p-2"
            aria-label="geeknative home"
            onClick={() => setOpen(false)}
          >
            <Logo className="text-[20px] lg:text-[22px]" />
          </Link>

          <nav aria-label="Primary" className="hidden lg:block">
            <ul className="flex items-center gap-6 xl:gap-8">
              {nav.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="group relative py-2 text-[14.5px] font-medium tracking-[-0.005em] text-ink/80 transition-colors hover:text-ink"
                  >
                    {item.label}
                    <span className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-brand transition-transform duration-500 ease-[var(--ease-expo)] group-hover:scale-x-100" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={hireUrl("nav")}
              className="hidden px-3 py-2 text-[14.5px] font-medium tracking-[-0.005em] text-ink/80 transition-colors hover:text-brand xl:inline-flex"
            >
              Talk to the team
            </a>
            <a
              href={links.github}
              className="hidden size-10 items-center justify-center rounded-full text-ink/80 transition-colors hover:text-ink sm:inline-flex"
              aria-label="geeknative on GitHub"
            >
              <GitHubIcon className="size-[19px]" />
            </a>
            <div className="hidden sm:block">
              <Button href="/docs/start-here/quick-start/" className="h-10 px-5 text-[14px]">
                Get started
              </Button>
            </div>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls="mobile-menu"
              className="relative z-10 -mr-2 inline-flex size-11 items-center justify-center lg:hidden"
            >
              <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
              <span className="relative block h-3 w-6">
                <span
                  className={`absolute left-0 top-0 h-[1.5px] w-6 bg-ink transition-transform duration-500 ease-[var(--ease-expo)] ${open ? "translate-y-[5.25px] rotate-45" : ""}`}
                />
                <span
                  className={`absolute bottom-0 left-0 h-[1.5px] w-6 bg-ink transition-transform duration-500 ease-[var(--ease-expo)] ${open ? "-translate-y-[5.25px] -rotate-45" : ""}`}
                />
              </span>
            </button>
          </div>
        </div>
      </header>
      {mobileMenu}
    </>
  );
}
