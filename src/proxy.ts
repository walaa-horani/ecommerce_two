import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, isAdminCookie } from "@/shared/auth/tokens";

/**
 * First line of defence for admin pages: non-admins get a real 307 to the
 * login page before anything renders. Pages and APIs still check on their own.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (await isAdminCookie(request.cookies.get(ADMIN_COOKIE)?.value)) return NextResponse.next();
  return NextResponse.redirect(new URL("/admin/login", request.url));
}

export const config = { matcher: ["/admin/events/:path*"] };
