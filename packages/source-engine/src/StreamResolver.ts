import type { VelaMediaRoute } from "../../vela-contract/src/types";

export interface ResolvedStream {
  route: VelaMediaRoute;
  requestHeaders: Record<string, string>;
  resolvedAt: number;
}

export interface StreamResolverOptions {
  allowedProtocols?: string[];
  allowInsecureHttp?: boolean;
}

const DEFAULT_PROTOCOLS = ["https:", "http:"];

/**
 * Normalizes route metadata for a native player adapter.
 * This does not bypass authentication, DRM or site access controls.
 */
export class StreamResolver {
  private readonly allowedProtocols: Set<string>;
  private readonly allowInsecureHttp: boolean;

  constructor(options: StreamResolverOptions = {}) {
    this.allowedProtocols = new Set(options.allowedProtocols ?? DEFAULT_PROTOCOLS);
    this.allowInsecureHttp = options.allowInsecureHttp ?? true;
  }

  resolve(route: VelaMediaRoute): ResolvedStream {
    const url = new URL(route.url);
    if (!this.allowedProtocols.has(url.protocol)) {
      throw new Error(`Unsupported stream URL protocol: ${url.protocol}`);
    }
    if (url.protocol === "http:" && !this.allowInsecureHttp) {
      throw new Error("Insecure HTTP stream URLs are disabled");
    }

    const requestHeaders: Record<string, string> = {};
    for (const [name, value] of Object.entries(route.headers ?? {})) {
      const key = name.trim();
      if (!key || /[\r\n]/.test(key) || /[\r\n]/.test(value)) {
        throw new Error("Invalid HTTP header metadata");
      }
      requestHeaders[key] = value;
    }

    if (route.userAgent && !hasHeader(requestHeaders, "user-agent")) {
      requestHeaders["User-Agent"] = route.userAgent;
    }
    if (route.referer && !hasHeader(requestHeaders, "referer")) {
      requestHeaders["Referer"] = route.referer;
    }

    return {
      route: { ...route, url: url.toString() },
      requestHeaders,
      resolvedAt: Date.now(),
    };
  }
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
}
