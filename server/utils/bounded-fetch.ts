export const UPSTREAM_TIMEOUT_MS = 30_000;

export type BoundedBodyErrorCategory = "body-too-large" | "body-read-failed";

export class BoundedBodyError extends Error {
  constructor(readonly category: BoundedBodyErrorCategory) {
    super(category);
    this.name = "BoundedBodyError";
  }
}

export type UpstreamErrorCategory = "timeout" | "http-status" | BoundedBodyErrorCategory | "fetch-failed";

export class UpstreamError extends Error {
  constructor(
    readonly category: UpstreamErrorCategory,
    readonly status?: number,
  ) {
    super(category);
    this.name = "UpstreamError";
  }
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // Preserve the bounded-read failure rather than exposing a secondary cancellation error.
  }
}

async function cancelBody(body: ReadableStream<Uint8Array> | null): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    // Preserve the original upstream status or read failure.
  }
}

/** Buffer a body only after enforcing a byte ceiling for every streamed chunk. */
export async function readBodyWithLimit(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<ArrayBuffer> {
  if (!body) return new ArrayBuffer(0);

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      if (size > maxBytes) throw new BoundedBodyError("body-too-large");
      chunks.push(value);
    }
  } catch (error) {
    await cancelReader(reader);
    if (error instanceof BoundedBodyError) throw error;
    throw new BoundedBodyError("body-read-failed");
  }

  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result.buffer as ArrayBuffer;
}

export async function readResponseWithLimit(response: Request | Response, maxBytes: number): Promise<ArrayBuffer> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await cancelBody(response.body);
    throw new BoundedBodyError("body-too-large");
  }
  return readBodyWithLimit(response.body, maxBytes);
}

/** Fetch and buffer an upstream body with an overall timeout and streaming byte ceiling. */
export async function fetchBounded(
  url: string,
  options: { maxBytes: number; headers?: HeadersInit; timeoutMs?: number },
): Promise<{ body: ArrayBuffer; contentType: string; status: number }> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? UPSTREAM_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(url, { headers: options.headers, signal: controller.signal });
    } catch {
      throw new UpstreamError(timedOut ? "timeout" : "fetch-failed");
    }

    if (!response.ok) {
      await cancelBody(response.body);
      throw new UpstreamError("http-status", response.status);
    }

    try {
      const body = await readResponseWithLimit(response, options.maxBytes);
      return {
        body,
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
        status: response.status,
      };
    } catch (error) {
      if (timedOut) throw new UpstreamError("timeout");
      if (error instanceof BoundedBodyError) throw new UpstreamError(error.category);
      throw new UpstreamError("body-read-failed");
    }
  } finally {
    clearTimeout(timeout);
  }
}

export function upstreamErrorCategory(error: unknown): UpstreamErrorCategory | "refresh-failed" {
  return error instanceof UpstreamError ? error.category : "refresh-failed";
}
