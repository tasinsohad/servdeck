import type { NextConfig } from "next";

if (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_SUPABASE_URL) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set for production builds (it also allows next/image to load menu photos).");
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  // Development only: let phones on the same Wi-Fi load the dev server at the Mac's private address
  // (e.g. http://192.168.0.230:3000), which QR codes printed from that address point to.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local"],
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
    serverActions: {
      // Photo and logo uploads go through server actions: 4 MB image + multipart overhead.
      // Vercel rejects request bodies over 4.5 MB before Next runs, so this is the ceiling.
      bodySizeLimit: "4.5mb",
    },
  },
  async headers() {
    return [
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
