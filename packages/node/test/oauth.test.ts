import { createHash } from "node:crypto";
import { afterEach, describe, expect, test } from "bun:test";
import {
  AUTH_URLS,
  OhnPayConnectionError,
  OhnPayInvalidRequestError,
  OhnPayOAuth,
  OhnPayOAuthError,
  type OhnPayOAuthOptions,
} from "../src/index.ts";
import { fakeFetch } from "./helpers.ts";

const CLIENT_ID = "app_01JBXA";
const CLIENT_SECRET = "c2VjcmV0LW9mLXRoZS1hcHAtZm9yLXRlc3Rz";
const REDIRECT_URI = "https://plugin.example/ohnpay/callback";
const SCOPES = ["orders:write", "orders:read", "webhooks:receive", "offline_access"];

function oauth(fetch: typeof globalThis.fetch, overrides: Partial<OhnPayOAuthOptions> = {}) {
  return new OhnPayOAuth({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    mode: "test",
    redirectUri: REDIRECT_URI,
    fetch,
    ...overrides,
  });
}

/** A token endpoint answer of the OAuth server. */
function tokenAnswer(fields: Record<string, unknown> = {}, status = 200): Response {
  return Response.json(
    {
      access_token: "ory_at_access1",
      refresh_token: "ory_rt_refresh1",
      token_type: "bearer",
      expires_in: 899,
      scope: "orders:write orders:read webhooks:receive offline_access",
      ...fields,
    },
    { status },
  );
}

function oauthError(status: number, error: string, description?: string): Response {
  return Response.json({ error, error_description: description }, { status });
}

function form(body: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body));
}

function basicOf(headers: Headers): [string, string] {
  const encoded = headers.get("authorization")!.replace(/^Basic /, "");
  const [id = "", secret = ""] = atob(encoded).split(":");

  return [decodeURIComponent(id), decodeURIComponent(secret)];
}

/** A redirect back to the App carrying `params`. */
function callback(params: Record<string, string>): string {
  return `${REDIRECT_URI}?${new URLSearchParams(params)}`;
}

describe("authorizeUrl", () => {
  test("asks for the scopes with a state and an S256 challenge of the verifier", async () => {
    const request = await oauth(fakeFetch().fetch).authorizeUrl({ scopes: SCOPES });

    const url = new URL(request.url);
    expect(url.origin + url.pathname).toBe(`${AUTH_URLS.test}/oauth2/auth`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: SCOPES.join(" "),
      state: request.state,
      code_challenge: createHash("sha256").update(request.codeVerifier).digest("base64url"),
      code_challenge_method: "S256",
    });
  });

  test("makes a new random state and verifier every time, 43 base64url characters", async () => {
    const client = oauth(fakeFetch().fetch);

    const first = await client.authorizeUrl({ scopes: SCOPES });
    const second = await client.authorizeUrl({ scopes: SCOPES });

    for (const value of [first.state, first.codeVerifier, second.state, second.codeVerifier]) {
      expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(second.state).not.toBe(first.state);
    expect(second.codeVerifier).not.toBe(first.codeVerifier);
    expect(first.state).not.toBe(first.codeVerifier);
  });

  test("never puts the verifier in the URL", async () => {
    const request = await oauth(fakeFetch().fetch).authorizeUrl({ scopes: SCOPES });

    expect(request.url).not.toContain(request.codeVerifier);
  });

  test("uses the Live server for live, or authBaseUrl", async () => {
    const live = await oauth(fakeFetch().fetch, { mode: "live" }).authorizeUrl({ scopes: SCOPES });
    const local = await oauth(fakeFetch().fetch, { authBaseUrl: "http://localhost:4444/" }).authorizeUrl({
      scopes: SCOPES,
    });

    expect(live.url.startsWith(`${AUTH_URLS.live}/oauth2/auth?`)).toBe(true);
    expect(local.url.startsWith("http://localhost:4444/oauth2/auth?")).toBe(true);
  });

  test("sends each scope once", async () => {
    const request = await oauth(fakeFetch().fetch).authorizeUrl({
      scopes: ["orders:read", "offline_access", "orders:read"],
    });

    expect(new URL(request.url).searchParams.get("scope")).toBe("orders:read offline_access");
  });

  test("refuses no scopes or a scope with a space", async () => {
    const client = oauth(fakeFetch().fetch);

    await expect(client.authorizeUrl({ scopes: [] })).rejects.toThrow(OhnPayInvalidRequestError);
    await expect(client.authorizeUrl({ scopes: ["orders:read offline_access"] })).rejects.toThrow(
      OhnPayInvalidRequestError,
    );
  });
});

describe("configuration", () => {
  const original = {
    window: (globalThis as Record<string, unknown>).window,
    document: (globalThis as Record<string, unknown>).document,
  };

  afterEach(() => {
    Object.assign(globalThis, original);
  });

  test("refuses to run in a browser", () => {
    Object.assign(globalThis, {
      window: {},
      document: {},
    });

    expect(() => oauth(fakeFetch().fetch)).toThrow(/server only/);
  });

  const refusals: Array<[string, Partial<OhnPayOAuthOptions>]> = [
    ["no clientId", { clientId: "" }],
    ["no clientSecret", { clientSecret: "" }],
    ["an unknown mode", { mode: "staging" as "live" }],
    ["a relative redirectUri", { redirectUri: "/callback" }],
    ["a redirectUri with a fragment", { redirectUri: `${REDIRECT_URI}#done` }],
  ];

  for (const [name, overrides] of refusals) {
    test(`refuses ${name}`, () => {
      expect(() => oauth(fakeFetch().fetch, overrides)).toThrow(OhnPayInvalidRequestError);
    });
  }
});

describe("exchangeCode", () => {
  async function started() {
    const server = fakeFetch(tokenAnswer());
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    return { server, client, request };
  }

  test("checks state, then trades the code with client_secret_basic and the verifier", async () => {
    const { server, client, request } = await started();

    const tokens = await client.exchangeCode(callback({ code: "code_1", state: request.state }), request);

    expect(server.requests).toHaveLength(1);
    const sent = server.requests[0]!;
    expect(`${sent.method} ${sent.url.href}`).toBe(`POST ${AUTH_URLS.test}/oauth2/token`);
    expect(sent.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(basicOf(sent.headers)).toEqual([CLIENT_ID, CLIENT_SECRET]);
    expect(form(sent.body)).toEqual({
      grant_type: "authorization_code",
      code: "code_1",
      redirect_uri: REDIRECT_URI,
      code_verifier: request.codeVerifier,
    });
    expect(sent.body).not.toContain(CLIENT_SECRET);
    expect(sent.headers.get("x-api-key")).toBeNull();

    expect(tokens).toMatchObject({
      accessToken: "ory_at_access1",
      refreshToken: "ory_rt_refresh1",
      tokenType: "bearer",
      expiresIn: 899,
      scopes: SCOPES,
    });
  });

  test("dates expiresAt from before the request was sent", async () => {
    const { client, request } = await started();
    const before = Date.now();

    const tokens = await client.exchangeCode(callback({ code: "code_1", state: request.state }), request);

    const expiresAt = Date.parse(tokens.expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 899_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 899_000);
  });

  test("reads the redirect back as a URL, a path, URLSearchParams or a parsed query", async () => {
    const { server, client, request } = await started();
    const params = { code: "code_1", state: request.state };

    await client.exchangeCode(new URL(callback(params)), request);
    await client.exchangeCode(`/ohnpay/callback?${new URLSearchParams(params)}`, request);
    await client.exchangeCode(new URLSearchParams(params), request);
    await client.exchangeCode({ ...params, extra: ["a", "b"] }, request);

    expect(server.requests.map((sent) => form(sent.body).code)).toEqual(["code_1", "code_1", "code_1", "code_1"]);
  });

  const stateFailures: Array<[string, (state: string) => Record<string, string>, (state: string) => string]> = [
    ["another state", () => ({ code: "code_1", state: "x".repeat(43) }), (state) => state],
    ["no state in the redirect back", () => ({ code: "code_1" }), (state) => state],
    ["no saved state", (state) => ({ code: "code_1", state }), () => ""],
    ["a saved state that is not a string", (state) => ({ code: "code_1", state }), () => undefined as unknown as string],
  ];

  for (const [name, params, saved] of stateFailures) {
    test(`refuses ${name} without calling the server`, async () => {
      const { server, client, request } = await started();

      const error = await client
        .exchangeCode(callback(params(request.state)), { ...request, state: saved(request.state) })
        .catch((caught) => caught);

      expect(error).toBeInstanceOf(OhnPayOAuthError);
      expect(error.code).toBe("invalid_state");
      expect(error.status).toBeNull();
      expect(server.requests).toHaveLength(0);
    });
  }

  test("checks state before an error sent back", async () => {
    const { client, request } = await started();

    const error = await client
      .exchangeCode(callback({ error: "access_denied", state: "forged-state-value" }), request)
      .catch((caught) => caught);

    expect(error.code).toBe("invalid_state");
  });

  test("throws the error sent back when the Owner declines", async () => {
    const { server, client, request } = await started();

    const error = await client
      .exchangeCode(
        callback({ error: "access_denied", error_description: "The Owner declined", state: request.state }),
        request,
      )
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayOAuthError);
    expect(error.code).toBe("access_denied");
    expect(error.description).toBe("The Owner declined");
    expect(error.message).toBe("access_denied: The Owner declined");
    expect(server.requests).toHaveLength(0);
  });

  test("refuses a redirect back without a code", async () => {
    const { client, request } = await started();

    const error = await client.exchangeCode(callback({ state: request.state }), request).catch((caught) => caught);

    expect(error.code).toBe("invalid_request");
  });

  test("maps the token endpoint's error and never retries", async () => {
    const server = fakeFetch(oauthError(400, "invalid_grant", "The code was already used"));
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    const error = await client
      .exchangeCode(callback({ code: "code_1", state: request.state }), request)
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayOAuthError);
    expect(error.code).toBe("invalid_grant");
    expect(error.status).toBe(400);
    expect(error.description).toBe("The code was already used");
    expect(server.requests).toHaveLength(1);
  });

  test("does not retry a 5xx either", async () => {
    const server = fakeFetch(new Response("<html>Bad gateway</html>", { status: 502 }), tokenAnswer());
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    const error = await client
      .exchangeCode(callback({ code: "code_1", state: request.state }), request)
      .catch((caught) => caught);

    expect(error.code).toBe("server_error");
    expect(error.status).toBe(502);
    expect(server.requests).toHaveLength(1);
  });

  test("a network failure is a connection error", async () => {
    const server = fakeFetch(new TypeError("fetch failed"));
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    await expect(
      client.exchangeCode(callback({ code: "code_1", state: request.state }), request),
    ).rejects.toBeInstanceOf(OhnPayConnectionError);
  });

  test("refreshToken is null without offline_access", async () => {
    const server = fakeFetch(tokenAnswer({ refresh_token: undefined, scope: "orders:read" }));
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: ["orders:read"] });

    const tokens = await client.exchangeCode(callback({ code: "code_1", state: request.state }), request);

    expect(tokens.refreshToken).toBeNull();
    expect(tokens.scopes).toEqual(["orders:read"]);
  });

  test("shows the scopes the store granted, which may be fewer", async () => {
    const server = fakeFetch(tokenAnswer({ scope: "orders:write orders:read offline_access" }));
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    const tokens = await client.exchangeCode(callback({ code: "code_1", state: request.state }), request);

    expect(tokens.scopes).not.toContain("webhooks:receive");
  });

  test("refuses an answer without an access token", async () => {
    const server = fakeFetch(Response.json({ token_type: "bearer" }));
    const client = oauth(server.fetch);
    const request = await client.authorizeUrl({ scopes: SCOPES });

    const error = await client
      .exchangeCode(callback({ code: "code_1", state: request.state }), request)
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(OhnPayOAuthError);
    expect(error.code).toBe("server_error");
  });
});

describe("refresh", () => {
  test("trades the refresh token for new tokens with client_secret_basic", async () => {
    const server = fakeFetch(tokenAnswer({ access_token: "ory_at_access2", refresh_token: "ory_rt_refresh2" }));

    const tokens = await oauth(server.fetch).refresh("ory_rt_refresh1");

    const sent = server.requests[0]!;
    expect(basicOf(sent.headers)).toEqual([CLIENT_ID, CLIENT_SECRET]);
    expect(form(sent.body)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "ory_rt_refresh1",
    });
    expect(tokens.accessToken).toBe("ory_at_access2");
    expect(tokens.refreshToken).toBe("ory_rt_refresh2");
  });

  test("calls at once with the same token share one request", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = fakeFetch(tokenAnswer({ refresh_token: "ory_rt_refresh2" }));
    const slowFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      await gate;

      return server.fetch(input, init);
    }) as typeof fetch;
    const client = oauth(slowFetch);

    const first = client.refresh("ory_rt_refresh1");
    const second = client.refresh("ory_rt_refresh1");
    release();

    expect(await first).toEqual(await second);
    expect(server.requests).toHaveLength(1);
  });

  test("sends again once the first call has finished", async () => {
    const server = fakeFetch(oauthError(400, "invalid_grant"), tokenAnswer());
    const client = oauth(server.fetch);

    await expect(client.refresh("ory_rt_refresh1")).rejects.toThrow(OhnPayOAuthError);
    await client.refresh("ory_rt_refresh1");

    expect(server.requests).toHaveLength(2);
  });

  test("a revoked connection answers invalid_grant", async () => {
    const server = fakeFetch(oauthError(400, "invalid_grant", "The refresh token was revoked"));

    const error = await oauth(server.fetch).refresh("ory_rt_old").catch((caught) => caught);

    expect(error.code).toBe("invalid_grant");
  });

  test("refuses an empty refresh token before sending", async () => {
    const server = fakeFetch(tokenAnswer());

    await expect(oauth(server.fetch).refresh("")).rejects.toThrow(OhnPayInvalidRequestError);
    expect(server.requests).toHaveLength(0);
  });

  test("form-encodes a Client ID and Secret with reserved characters", async () => {
    const server = fakeFetch(tokenAnswer());

    await oauth(server.fetch, { clientId: "app:1", clientSecret: "s3cr:t/+=" }).refresh("ory_rt_refresh1");

    const encoded = server.requests[0]!.headers.get("authorization")!.replace(/^Basic /, "");
    expect(atob(encoded)).toBe("app%3A1:s3cr%3At%2F%2B%3D");
    expect(basicOf(server.requests[0]!.headers)).toEqual(["app:1", "s3cr:t/+="]);
  });

  test("times out a request that does not answer", async () => {
    const hanging = ((_input: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;

    await expect(oauth(hanging, { timeoutMs: 20 }).refresh("ory_rt_refresh1")).rejects.toThrow(/within 20 ms/);
  });
});
