import { createHmac } from "node:crypto";

/** A request the fake `fetch` received. */
export interface RecordedRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
}

/** What the fake `fetch` answers: a response, or a thrown network error. */
export type FakeAnswer = Response | Error;

/**
 * A `fetch` that records each request and answers from a list in order.
 * The last answer repeats when the list runs out.
 */
export function fakeFetch(...answers: FakeAnswer[]) {
  const requests: RecordedRequest[] = [];

  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    requests.push({
      method: init.method ?? "GET",
      url: new URL(String(input)),
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? init.body : "",
    });

    const answer = answers[Math.min(requests.length - 1, answers.length - 1)]!;
    if (answer instanceof Error) throw answer;

    return answer.clone();
  };

  return {
    fetch: fetch as typeof globalThis.fetch,
    requests,
  };
}

/** A JSON answer in the Merchant API envelope. */
export function ok(data: unknown, status = 200): Response {
  return Response.json(
    {
      success: true,
      data,
    },
    { status },
  );
}

/** An error answer in the Merchant API envelope. */
export function fail(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    {
      success: false,
      error: {
        code,
        message: `${code} message`,
        requestId: "req_test",
      },
    },
    {
      status,
      headers,
    },
  );
}

/** The server's own check (apps/merchant-api merchant-auth): HMAC of `{t}.{METHOD}.{path+query}.{body}`. */
export function serverSignature(secret: string, request: RecordedRequest): string {
  const timestamp = request.headers.get("x-timestamp");

  return createHmac("sha256", secret)
    .update(`${timestamp}.${request.method.toUpperCase()}.${request.url.pathname}${request.url.search}.`)
    .update(request.body)
    .digest("hex");
}

/** A webhook header as merchant-api's worker signs it (packages/core webhooks.ts). */
export function webhookHeader(secret: string, body: string, timestamp: number): string {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

  return `t=${timestamp},v1=${signature}`;
}
