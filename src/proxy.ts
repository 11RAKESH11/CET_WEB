import { NextResponse, type NextRequest } from "next/server";

/** The browser runs only scripts that carry this request's random number, so text that slips into a page cannot run. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // equations place their parts with style attributes
    "img-src 'self' blob: data:",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = { matcher: [{ source: "/((?!api/|media/|_next/static|_next/image|favicon.ico|sw.js).*)", missing: [{ type: "header", key: "next-router-prefetch" }] }] };
