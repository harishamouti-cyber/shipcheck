import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/** Keeps the Supabase session cookie fresh and sends signed-out visitors to /login. */
export async function proxy(request: NextRequest) {
  // Polar adds a login code for its customer portal when it sends buyers back. We don't use it: drop it before
  // it lands in the sign-in link, the browser history or a page.
  if (request.nextUrl.searchParams.has("customer_session_token")) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("customer_session_token");
    return NextResponse.redirect(clean);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPrivate = path.startsWith("/dashboard") || path.startsWith("/scans") || path.startsWith("/admin");
  if (!data.user && isPrivate) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  // API routes authenticate themselves (and large uploads must not be buffered by the proxy).
  matcher: ["/dashboard/:path*", "/scans/:path*", "/admin/:path*", "/login", "/signup", "/auth/:path*"],
};
