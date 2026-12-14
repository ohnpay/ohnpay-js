import { constantTimeEqual, randomBase64Url, sha256Base64Url } from "./crypto.ts";
import {
  OhnPayConnectionError,
  OhnPayInvalidRequestError,
  OhnPayOAuthError,
} from "./errors.ts";
import { assertServerRuntime, isModeName, type ModeName } from "./runtime.ts";
import type { OAuthScope, OAuthTokens } from "./types.ts";
import { VERSION } from "./version.ts";

/** Options of `new OhnPayOAuth()`: one App, one mode. */
export interface OhnPayOAuthOptions {
  /** Client ID of the App for this mode, from developer.ohnpay.com. */
  clientId: string;
  /** Client Secret of the App for this mode. Server side only. */
  clientSecret: string;
  /** `live` or `test` (Sandbox). Each mode has its own Client ID, Client Secret and tokens. */
  mode: ModeName;
  /**
   * Where Ohnpay sends the Owner back, exactly as registered for this mode:
   * same scheme, host, port, path and trailing slash. Sent on both the authorize
   * request and the code exchange, which must match.
   */
  redirectUri: string;
  /** Overrides the OAuth server, e.g. for Staging or a local one. Without a path. */
  authBaseUrl?: string;
  /** Per request, in milliseconds. Default 10000. */
  timeoutMs?: number;
  /** A `fetch` to use instead of the global one, e.g. for tests or a proxy. */
  fetch?: typeof fetch;
}

/** OAuth server of each mode. */
export const AUTH_URLS = {
  live: "https://auth.ohnpay.com",
  test: "https://sandbox-auth.ohnpay.com",
} as const;

/** What to put in the authorize request. */
export interface AuthorizeUrlParams {
  /** Scopes to ask the store for. Include `offline_access` to get a refresh token. */
  scopes: OAuthScope[];
}

/**
 * An authorize request ready to send. Save `state` and `codeVerifier` where only
 * this browser's session reaches them (a server-side session or an encrypted,
 * `HttpOnly` cookie), then redirect to `url`.
 */
export interface AuthorizationRequest {
  /** Send the Owner's browser here. */
  url: string;
  /** Random and single-use. `exchangeCode` checks that the redirect back carries it. */
  state: string;
  /** PKCE secret behind the `S256` challenge in `url`. Never put it in a URL. */
  codeVerifier: string;
}

/** What `exchangeCode` checks the redirect back against: the saved part of an `AuthorizationRequest`. */
export type AuthorizationChecks = Pick<AuthorizationRequest, "state" | "codeVerifier">;

/**
 * The redirect back to `redirectUri`: the full URL, a path with its query
 * string (Express `req.originalUrl`), its `URLSearchParams`, or a parsed query
 * object (Express `req.query`).
 */
export type OAuthCallback = string | URL | URLSearchParams | Record<string, unknown>;

/** Visible ASCII but space, `"` and `\`: a scope-token of RFC 6749 section 3.3. */
const SCOPE_PATTERN = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

const DEFAULT_TIMEOUT_MS = 10_000;

/** Bytes of randomness in `state` and the code verifier: 43 characters each. */
const RANDOM_BYTES = 32;

/** Lets `new URL()` read a path without a host; the host itself is never used. */
const RELATIVE_BASE = "https://callback.invalid";

/**
 * OAuth client of a developer App: connects stores to the App and keeps their
 * tokens fresh. It holds the App's Client Secret, so it runs on the App's
 * server only. Use one per mode.
 *
 * ```ts
 * const oauth = new OhnPayOAuth({ clientId, clientSecret, mode: "test", redirectUri });
 * const { url, state, codeVerifier } = await oauth.authorizeUrl({
 *   scopes: ["orders:write", "orders:read", "webhooks:receive", "offline_access"],
 * });
 * // After the redirect back:
 * const tokens = await oauth.exchangeCode(request.url, { state, codeVerifier });
 * const ohnpay = new OhnPay({ accessToken: tokens.accessToken, mode: "test" });
 * ```
 */
export class OhnPayOAuth {
  readonly #clientId: string;
  readonly #redirectUri: string;
  readonly #authBaseUrl: string;
  readonly #basicCredentials: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;
  /** Refreshes in flight in this process, by refresh token. */
  readonly #refreshing = new Map<string, Promise<OAuthTokens>>();

  constructor(options: OhnPayOAuthOptions) {
    assertServerRuntime();
    assertPresent("clientId", options.clientId);
    assertPresent("clientSecret", options.clientSecret);
    assertRedirectUri(options.redirectUri);

    this.#clientId = options.clientId;
    this.#redirectUri = options.redirectUri;
    this.#authBaseUrl = authBaseUrl(options);
    this.#basicCredentials = basicCredentials(options.clientId, options.clientSecret);
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * Build the URL that asks a store's Owner to connect the App, with a fresh
   * `state` and a PKCE `S256` challenge. The Owner signs in at Ohnpay, picks one
   * store they own and approves; Ohnpay then sends the browser to `redirectUri`.
   */
  async authorizeUrl(params: AuthorizeUrlParams): Promise<AuthorizationRequest> {
    const scopes = scopeList(params.scopes);
    const state = randomBase64Url(RANDOM_BYTES);
    const codeVerifier = randomBase64Url(RANDOM_BYTES);
    const codeChallenge = await sha256Base64Url(codeVerifier);

    const url = new URL(`${this.#authBaseUrl}/oauth2/auth`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: this.#clientId,
      redirect_uri: this.#redirectUri,
      scope: scopes.join(" "),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();

    return {
      url: url.toString(),
      state,
      codeVerifier,
    };
  }

  /**
   * Finish the connection from the redirect back: check `state`, then trade the
   * code for the store's tokens. Throws `OhnPayOAuthError` with `invalid_state`
   * when `state` is missing or not the saved one (answer 400 and stop), or with
   * the error Ohnpay sent back, such as `access_denied` when the Owner declined.
   *
   * A code works once and is never retried: on any failure, start over with
   * `authorizeUrl`.
   */
  async exchangeCode(callback: OAuthCallback, checks: AuthorizationChecks): Promise<OAuthTokens> {
    const params = callbackParams(callback);

    // Before anything else, error answers included: an answer that is not for this browser's request must not be acted on.
    assertState(params.get("state"), checks.state);

    const error = params.get("error");
    if (error !== null) {
      throw new OhnPayOAuthError({
        code: error,
        description: params.get("error_description"),
        status: null,
      });
    }

    const code = params.get("code");
    if (code === null || code === "") {
      throw new OhnPayOAuthError({
        code: "invalid_request",
        description: "The redirect back has no code",
        status: null,
      });
    }
    assertPresent("codeVerifier", checks.codeVerifier);

    return this.#requestTokens({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.#redirectUri,
      code_verifier: checks.codeVerifier,
    });
  }

  /**
   * Trade a refresh token for new tokens of the same App connection. The old
   * refresh token stops working at once: save the new tokens before using them.
   *
   * Never refresh one connection from two places at once. Using a refresh token
   * a second time makes Ohnpay revoke every token of the connection, and the
   * store's Owner must connect the App again. Hold a lock per connection across
   * processes; within this process, calls with the same token share one request.
   * Never retried by the SDK.
   */
  async refresh(refreshToken: string): Promise<OAuthTokens> {
    assertPresent("refreshToken", refreshToken);

    const inFlight = this.#refreshing.get(refreshToken);
    if (inFlight !== undefined) return inFlight;

    const request = this.#requestTokens({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }).finally(() => this.#refreshing.delete(refreshToken));
    this.#refreshing.set(refreshToken, request);

    return request;
  }

  /**
   * POST the token endpoint once. A code or refresh token works once, so a retry
   * after an answer that was lost would spend it a second time: a used code gets
   * nothing, and a reused refresh token revokes the whole connection.
   */
  async #requestTokens(form: Record<string, string>): Promise<OAuthTokens> {
    // Taken before sending, so expiresAt is never later than the server's own.
    const sentAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);

    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(`${this.#authBaseUrl}/oauth2/token`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": `ohnpay-node/${VERSION}`,
          // client_secret_basic: the App's clients accept the secret in this header only.
          Authorization: `Basic ${this.#basicCredentials}`,
        },
        body: new URLSearchParams(form).toString(),
        signal: controller.signal,
        redirect: "manual",
      });
      text = await response.text();
    } catch (cause) {
      const message = controller.signal.aborted
        ? `Ohnpay did not answer the token request within ${this.#timeoutMs} ms`
        : "Could not reach Ohnpay for the token request";

      throw new OhnPayConnectionError(message, { cause });
    } finally {
      clearTimeout(timer);
    }

    const body = parseJson(text);
    if (!response.ok) {
      throw tokenEndpointError(response.status, body);
    }

    return tokensFrom(body, sentAt, response.status);
  }
}

/** The OAuth server of the mode, or the override without a trailing slash. */
function authBaseUrl(options: OhnPayOAuthOptions): string {
  if (options.authBaseUrl !== undefined) {
    return options.authBaseUrl.replace(/\/+$/, "");
  }
  if (isModeName(options.mode)) {
    return AUTH_URLS[options.mode];
  }

  throw new OhnPayInvalidRequestError("mode must be live or test; pass authBaseUrl to use another server");
}

/**
 * `client_secret_basic` of RFC 6749 section 2.3.1: Client ID and Secret are
 * form-encoded before they are joined, so a `:` in either cannot shift the split.
 */
function basicCredentials(clientId: string, clientSecret: string): string {
  return btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`);
}

function assertRedirectUri(value: unknown): void {
  assertPresent("redirectUri", value);

  const url = parseUrl(value as string);
  if (url !== null && url.hash === "") return;

  throw new OhnPayInvalidRequestError("redirectUri must be an absolute URL without a #fragment");
}

/** `new URL()` that answers `null` instead of throwing; `URL.canParse` is missing on early Node 18. */
function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** The scopes once each, in the order given. */
function scopeList(scopes: unknown): string[] {
  const valid = Array.isArray(scopes)
    && scopes.length > 0
    && scopes.every((scope) => typeof scope === "string" && SCOPE_PATTERN.test(scope));
  if (!valid) {
    throw new OhnPayInvalidRequestError("scopes must be a non-empty list of scope names without spaces");
  }

  return [...new Set(scopes as string[])];
}

function callbackParams(callback: OAuthCallback): URLSearchParams {
  if (callback instanceof URLSearchParams) return callback;
  if (callback instanceof URL) return callback.searchParams;
  if (typeof callback === "string") return queryOf(callback);

  // A parsed query keeps strings only: a parameter sent twice arrives as an array and is dropped.
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(callback)) {
    if (typeof value === "string") {
      params.set(name, value);
    }
  }

  return params;
}

/** Query of a full URL or of a path; one that does not parse has none, so the `state` check fails. */
function queryOf(url: string): URLSearchParams {
  try {
    return new URL(url, RELATIVE_BASE).searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/**
 * The redirect back must carry the `state` this browser's session saved. A
 * missing value on either side fails: an expired session must never turn the
 * check off, or anyone could make the App connect their store to a victim's account.
 */
function assertState(received: string | null, expected: unknown): void {
  const matches = typeof expected === "string"
    && expected !== ""
    && received !== null
    && constantTimeEqual(received, expected);
  if (matches) return;

  throw new OhnPayOAuthError({
    code: "invalid_state",
    description: "state of the redirect back is missing or not the one saved for this browser",
    status: null,
  });
}

/** The token endpoint's error answer (RFC 6749 section 5.2); a page without one still gets a code. */
function tokenEndpointError(status: number, body: unknown): OhnPayOAuthError {
  const error = isObject(body) && typeof body.error === "string" ? body.error : null;
  const description = isObject(body) && typeof body.error_description === "string"
    ? body.error_description
    : null;

  return new OhnPayOAuthError({
    code: error ?? (status >= 500 ? "server_error" : "invalid_request"),
    description: description ?? (error === null ? `The token endpoint answered HTTP ${status}` : null),
    status,
  });
}

function tokensFrom(body: unknown, sentAt: number, status: number): OAuthTokens {
  const valid = isObject(body)
    && typeof body.access_token === "string"
    && body.access_token !== ""
    && typeof body.expires_in === "number";
  if (!valid) {
    throw new OhnPayOAuthError({
      code: "server_error",
      description: "The token endpoint answered without access_token and expires_in",
      status,
    });
  }

  const refreshToken = typeof body.refresh_token === "string" && body.refresh_token !== ""
    ? body.refresh_token
    : null;
  const scope = typeof body.scope === "string" ? body.scope : "";
  const expiresIn = body.expires_in as number;

  return {
    accessToken: body.access_token as string,
    refreshToken,
    tokenType: typeof body.token_type === "string" ? body.token_type : "bearer",
    expiresIn,
    expiresAt: new Date(sentAt + expiresIn * 1000).toISOString(),
    scopes: scope.split(" ").filter((name) => name !== ""),
  };
}

function assertPresent(field: string, value: unknown): void {
  if (typeof value === "string" && value !== "") return;

  throw new OhnPayInvalidRequestError(`${field} must be a non-empty string`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
