// The web app manifest tells phones how to install the app on the home screen:
// its name, icon and colours. Next.js serves this at /manifest.webmanifest.

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sax Practice",
    short_name: "Sax Practice",
    description: "Daily practice tools for alto sax players.",
    start_url: "/",
    display: "standalone",
    background_color: "#fbf8f1",
    theme_color: "#d4a017",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
