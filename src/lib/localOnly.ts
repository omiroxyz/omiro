import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { trustsProxyHeaders } from "@/lib/netkey";

export const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Owner tools, local only: on any public host such a route is a 404, and behind our proxy it is one whatever the Host header says. */
export async function localOnly() {
  const host = (await headers()).get("host") ?? "";
  if (!LOCAL_HOST.test(host) || trustsProxyHeaders()) notFound();
}
