import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/shared/db/types";

const PUBLIC_AUTH_ROUTES = ["/login", "/register"];
const PASSWORD_CHANGE_ROUTE = "/change-password";
const MACHINE_OR_PWA_PREFIXES = [
  "/api/health",
  "/api/webhooks/",
  "/api/integrations/",
  "/api/cron/",
  "/manifest.webmanifest",
  "/sw.js",
];

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isMachineOrPwaRoute(pathname: string): boolean {
  return MACHINE_OR_PWA_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function isPublicAuthRoute(pathname: string): boolean {
  return PUBLIC_AUTH_ROUTES.some((route) => matchesRoute(pathname, route));
}

function isPasswordChangeRoute(pathname: string): boolean {
  return matchesRoute(pathname, PASSWORD_CHANGE_ROUTE);
}

/**
 * Refresca la sesión de Supabase en cookies y protege las rutas internas del CRM.
 * Vive dentro de src/shared/auth/ para mantener el desacople total de Auth.
 * Invocado desde src/proxy.ts (convención oficial de Next.js 16).
 */
export async function handleAuthSessionProxy(
  request: NextRequest
): Promise<NextResponse> {
  if (isMachineOrPwaRoute(request.nextUrl.pathname)) {
    return NextResponse.next({ request });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });

        Object.entries(headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // Usuario sin sesión: solo puede ver /login y /register
  if (!user && !isPublicAuthRoute(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/" && !isPasswordChangeRoute(pathname)) {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Usuario autenticado: nunca redirigir desde /change-password (evita loops con must_change_password)
  if (
    user &&
    isPublicAuthRoute(pathname) &&
    !request.nextUrl.searchParams.has("reason")
  ) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl);
  }

  return response;
}
