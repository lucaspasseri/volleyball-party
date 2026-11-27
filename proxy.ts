import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth/server";

const sessionProxy = auth?.middleware({
  publicRoutes: [
    "/", "/auth/callback", "/organizador", "/admin/event", "/admin/analytics", "/admin/analytics/spatial",
    "/admin/analytics/behavioral", "/admin/analytics/data", "/api/analytics/export",
  ],
});

export async function proxy(request: NextRequest) {
  // Organizer routes enforce authorization at the data boundary.
  const response = sessionProxy
    ? await sessionProxy(request)
    : NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  if (request.nextUrl.pathname === "/auth/callback")
    response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export const config = {
  matcher: [
    "/", "/auth/callback", "/organizador/:path*", "/admin/event", "/admin/analytics", "/admin/analytics/spatial",
    "/admin/analytics/behavioral", "/admin/analytics/data", "/api/analytics/export",
  ],
};
