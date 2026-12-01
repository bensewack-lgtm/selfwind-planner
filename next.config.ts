import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Room for syllabus photos and PDFs in "Just type it" uploads (Vercel's own
    // request limit is about 4.5 MB; photos are shrunk in the browser first).
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
