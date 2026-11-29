// The home screen: a friendly welcome and a big button for each tool.

import Link from "next/link";
import { tabs } from "@/components/tabs";

export default function HomePage() {
  return (
    <section className="space-y-6">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brass">Alto sax</p>
        <h1 className="text-3xl font-extrabold">Ready to practice? 🎷</h1>
        <p className="mt-1 text-muted">A few minutes every day beats one long session a week.</p>
      </header>

      <ul className="grid grid-cols-2 gap-3">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              className="flex h-full flex-col gap-2 rounded-2xl border border-line bg-surface p-4 shadow-sm active:scale-95 transition"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brass/15 text-brass">
                <tab.Icon className="h-6 w-6" />
              </span>
              <span className="font-bold">{tab.label}</span>
              <span className="text-sm text-muted">{tab.blurb}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
