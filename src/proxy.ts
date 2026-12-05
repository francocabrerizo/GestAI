import type { NextRequest } from "next/server";
import { handleAuthSessionProxy } from "@/shared/auth/middleware";

/**
 * En Next.js 16, `proxy.ts` reemplaza la convención deprecada `middleware.ts`.
 * Delega el refresco de sesión y la protección de rutas a `src/shared/auth/middleware.ts`.
 */
export async function proxy(request: NextRequest) {
  return handleAuthSessionProxy(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest\\.webmanifest|sw\\.js|api/health|api/webhooks/|api/integrations/|api/cron/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)",
  ],
};
