import { NextRequest, NextResponse } from "next/server";

/**
 * Encaminha /api para o FastAPI. O navegador continua usando o domínio oficial, então OAuth, webhook e
 * endereços públicos não mudam. API_ORIGIN e API_PROXY_SECRET existem apenas no servidor.
 */
export function middleware(req: NextRequest) {
  const origin = process.env.API_ORIGIN || (process.env.VERCEL ? "" : `http://127.0.0.1:${process.env.API_PORT || "8001"}`);
  if (!origin) return NextResponse.json({ detail: "Serviço temporariamente indisponível." }, { status: 503 });

  const headers = new Headers(req.headers);
  headers.delete("x-arenago-proxy");
  headers.delete("x-arenago-client-ip");
  const secret = process.env.API_PROXY_SECRET;
  const ip = req.headers.get("x-real-ip"); // definido pela Vercel, não pelo cliente
  if (secret && ip) {
    headers.set("x-arenago-proxy", secret);
    headers.set("x-arenago-client-ip", ip);
  }
  return NextResponse.rewrite(new URL(req.nextUrl.pathname + req.nextUrl.search, origin), { request: { headers } });
}

// A Vercel recusa middleware Edge em projetos com "services": precisa ser Node.js.
export const config = { matcher: "/api/:path*", runtime: "nodejs" };
