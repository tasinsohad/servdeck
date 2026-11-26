import type { NextConfig } from "next";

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
      // Photo and logo uploads go through server actions: 5 MB image + multipart overhead.
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
