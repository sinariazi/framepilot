"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const navigation = [
  { href: "/", label: "Overview", icon: "dashboard" },
  { href: "/projects", label: "Projects", icon: "projects" },
  { href: "/brand-presets", label: "Brand presets", icon: "film" },
  { href: "/diagnostics", label: "Diagnostics", icon: "health" },
  { href: "/settings", label: "Configuration", icon: "settings" },
] as const;
type IconName =
  (typeof navigation)[number]["icon"] | "plus" | "arrow" | "film" | "check";
export function StudioIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    projects: (
      <>
        <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z" />
        <path d="M3 10h18" />
      </>
    ),
    health: <path d="M2 12h5l3-7 4 14 3-7h5" />,
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    film: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 4v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
export function StudioShell({
  children,
  channelAuthoring = false,
  creatorWorkflow = false,
}: {
  children: ReactNode;
  channelAuthoring?: boolean;
  creatorWorkflow?: boolean;
}) {
  const pathname = usePathname();
  const items = creatorWorkflow
    ? [
        navigation[0],
        { href: "/channels", label: "Channels", icon: "film" as const },
        { href: "/projects", label: "Videos", icon: "projects" as const },
        { href: "/styles", label: "Styles & themes", icon: "film" as const },
        { href: "/settings", label: "Settings", icon: "settings" as const },
      ]
    : [...navigation, ...(channelAuthoring ? [{ href: "/channels", label: "Channels", icon: "film" as const }] : [])];
  return (
    <div className="studio">
      <a className="skip-link" href="#studio-main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Link href="/" className="brand" aria-label="FramePilot home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="25" height="25">
              <path d="M8 7h17l-6 7H8zM8 17h12l-6 8H8z" fill="currentColor" />
            </svg>
          </span>
          <span>
            FramePilot<small>CREATOR STUDIO</small>
          </span>
        </Link>
        <Link className="button primary sidebar-create" href={creatorWorkflow ? "/projects/new?choose=1" : "/projects/new"}>
          <StudioIcon name="plus" />
          {creatorWorkflow ? "New video" : "New project"}
        </Link>
        <nav aria-label="Main navigation" className="navigation">
          {items.map((item) => {
            const styleRoute = pathname === "/brand-presets" || pathname.startsWith("/brand-presets/") ||
              pathname === "/channels/native-themes" || pathname === "/channels/profiles";
            const active = creatorWorkflow && styleRoute ? item.href === "/styles" :
              creatorWorkflow && pathname === "/standalone" ? item.href === "/projects" :
              creatorWorkflow && pathname === "/diagnostics" ? item.href === "/settings" :
              item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? "nav-link active" : "nav-link"}
                aria-current={active ? "page" : undefined}
              >
                <StudioIcon name={item.icon} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <span className="local-mark" aria-hidden="true" />
          <div>
            Local workspace<small>Single-user mode</small>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span className="topbar-label">
            Workspace <span aria-hidden="true">/</span> Studio
          </span>
          <span className="local-label">Local-first</span>
        </header>
        <main id="studio-main" tabIndex={-1} className="main-content">
          {children}
        </main>
        <footer className="workspace-footer">
          FramePilot · Local creator workspace
        </footer>
      </div>
    </div>
  );
}
