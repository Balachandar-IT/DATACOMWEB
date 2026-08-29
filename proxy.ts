import { type NextRequest, NextResponse } from "next/server";

const privatePrefixes = [
  "/api",
  "/dashboard",
  "/dashboard-login",
  "/dashboard-logout",
  "/owner-login",
];

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const pathname = request.nextUrl.pathname;
  const isPrivate = privatePrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  response.headers.set(
    "Cache-Control",
    isPrivate
      ? "private, no-store, no-transform"
      : "public, max-age=0, must-revalidate, no-transform",
  );
  return response;
}

export const config = {
  matcher: "/:path*",
};
