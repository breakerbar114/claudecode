"use client";
// "use client" means this component runs in the browser.
// We need that because it reads the current URL to highlight the active tab.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { tabs } from "./tabs";

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      // fixed + bottom-0 pins the bar to the bottom of the screen.
      // pb-[env(safe-area-inset-bottom)] keeps it clear of the iPhone home bar.
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto flex max-w-md">
        {tabs.map((tab) => {
          const isActive = pathname.startsWith(tab.href);
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-col items-center gap-1 py-2 text-xs font-semibold ${
                  isActive ? "text-brass" : "text-muted"
                }`}
              >
                <tab.Icon className="h-6 w-6" />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
