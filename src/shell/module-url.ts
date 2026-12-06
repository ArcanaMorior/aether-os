/**
 * Installing a module from a URL.
 *
 * A module is one file, so a URL is enough: fetch it, read the manifest, show
 * the grant, and only then write it into the workspace. The origin is stored with
 * the module, because "where did this code come from" is part of the grant.
 *
 * The fetch is injectable so the behaviour can be tested without a server.
 */
import { parseModule, type ModuleManifest } from "@/kernel/modules";

export type UrlFetch = (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export type UrlModuleResult =
  | { ok: true; manifest: ModuleManifest; source: string; url: string }
  | { ok: false; error: string };

/** Only http(s) — a module is fetched, never read from the local machine. */
export function isFetchableUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;
    return !isPrivateHost(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Loopback and private ranges are refused: a URL someone pasted must not turn
 * this tab into a scanner of the local network. The bridge exists for talking to
 * this machine, and it is a separate, explicit decision.
 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host === "0.0.0.0") return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export async function fetchModule(options: {
  url: string;
  fetchImpl?: UrlFetch;
  maxBytes?: number;
  timeoutMs?: number;
}): Promise<UrlModuleResult> {
  const url = options.url.trim();
  if (!isFetchableUrl(url)) return { ok: false, error: "That is not an http(s) URL." };

  // SAFETY: the URL was validated above (http/https, no credentials, no private
  // host) and is supplied by the operator in their own browser — this is not a
  // server-side proxy, and the same-origin policy still applies to the response.
  const fetchImpl: UrlFetch = options.fetchImpl ?? ((target) => fetch(target));
  const maxBytes = options.maxBytes ?? 512_000;
  const timeoutMs = options.timeoutMs ?? 8_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url);
    if (!response.ok) {
      return {
        ok: false,
        error: `The server answered ${response.status}. A module URL must be publicly readable (CORS allowed).`,
      };
    }
    const text = await response.text();
    if (text.length > maxBytes) return { ok: false, error: "That file is too large to be a module." };
    const parsed = parseModule(text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, manifest: parsed.manifest, source: text, url };
  } catch (error) {
    const message = (error as Error).name === "AbortError" ? "the request timed out" : (error as Error).message;
    return { ok: false, error: `Could not fetch the module: ${message}.` };
  } finally {
    clearTimeout(timer);
  }
}
