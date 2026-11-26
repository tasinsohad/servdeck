import type { NextConfig } from "next";

if (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_SUPABASE_URL) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set for production builds (it also allows next/image to load menu photos).");
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  /* config options here */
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
};

export default nextConfig;
