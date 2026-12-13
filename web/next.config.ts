import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: { root: process.cwd(), rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } } },
  // In development the FastAPI server runs beside Next. On Vercel, vercel.json routes /api.
  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];
    return [{ source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" }];
  },
};

export default nextConfig;
