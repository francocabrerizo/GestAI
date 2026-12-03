import type { NextConfig } from "next";

const isWindows = process.platform === "win32";

const nextConfig: NextConfig = {
  output: "standalone",
  // GestAI es un CRM multi-tenant 100% autenticado por sesión (cookies + RLS).
  // `forceWorkerThreads` solo se aplica en desarrollo/build local en Windows para
  // sortear el bloqueo de loopback; en contenedores Linux VPS/Docker queda desactivado.
  ...(isWindows
    ? {
        experimental: {
          turbopackPluginRuntimeStrategy: "forceWorkerThreads",
        },
      }
    : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
