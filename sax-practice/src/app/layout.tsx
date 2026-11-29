// The layout wraps every page. Anything here (like the bottom tab bar)
// shows up on every screen of the app.

import type { Metadata, Viewport } from "next";
import BottomNav from "@/components/BottomNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sax Practice",
  description: "Daily practice tools for alto sax players: metronome, tuner, timer and weekly plans.",
  // Lets iPhone users "Add to Home Screen" and open it like an app.
  appleWebApp: { capable: true, title: "Sax Practice", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // lets us use the full screen on phones with a notch
  themeColor: "#d4a017",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        {/* pb-24 leaves room so content never hides behind the bottom tabs */}
        <main className="mx-auto max-w-md px-4 pt-6 pb-24">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
