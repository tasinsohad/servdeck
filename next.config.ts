import type { NextConfig } from "next";

if (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_SUPABASE_URL) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set for production builds (it also allows next/image to load menu photos).");
}

if (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_SITE_URL) {
  throw new Error("NEXT_PUBLIC_SITE_URL must be set for production builds (QR codes and links are built from it).");
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  // Development only: let phones on the same Wi-Fi load the dev server at the Mac's private address
  // (e.g. http://192.168.0.230:3000), which QR codes printed from that address point to.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*", "172.17.*.*", "172.18.*.*", "172.19.*.*", "172.20.*.*", "172.21.*.*", "172.22.*.*", "172.23.*.*", "172.24.*.*", "172.25.*.*", "172.26.*.*", "172.27.*.*", "172.28.*.*", "172.29.*.*", "172.30.*.*", "172.31.*.*", "*.local"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    // Dish photos and logos: only the public menu-images bucket of our own Supabase project.
    remotePatterns: [new URL(`${supabaseUrl}/storage/v1/object/public/menu-images/**`)],
  },
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
    serverActions: {
      // Photo and logo uploads go through server actions: 4 MB image + multipart overhead.
      // Vercel rejects request bodies over 4.5 MB before Next runs, so this is the ceiling.
      bodySizeLimit: "4.5mb",
    },
  },
  async redirects() {
    return [
      {
        // The first address, on Vercel: old links and QR codes open the live site. Temporary, so no browser remembers it
        // and going back to Vercel stays possible.
        source: "/:path*",
        has: [{ type: "host", value: "servdeck\\.vercel\\.app" }],
        destination: "https://www.servdeck.xyz/:path*",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        // Android offers to install the app only for this type. Same address for every version, so always check for a newer one.
        source: "/downloads/servdeck.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="Servdeck.apk"' },
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
      {
        // The service worker must never be served from a cache, or phones keep running an old one.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
