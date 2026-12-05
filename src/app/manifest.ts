import type { MetadataRoute } from "next";

/** Lets phones install KisahKisah to the home screen as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KisahKisah: every film has a kisah",
    short_name: "KisahKisah",
    description: "Log, review and collect films and series, with Southeast Asia in the spotlight.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#15171c",
    theme_color: "#15171c",
    categories: ["entertainment", "social", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Log a film", url: "/films", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Events", url: "/events", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Kedai", url: "/kedai", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
