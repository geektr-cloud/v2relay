import { describe, expect, it } from "vitest";
import { readBodyWithLimit, readResponseWithLimit } from "./bounded-fetch";

describe("bounded body reads", () => {
  it("joins streamed chunks up to the exact limit", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("ab"));
        controller.enqueue(new TextEncoder().encode("cd"));
        controller.close();
      },
    });

    const result = await readBodyWithLimit(body, 4);

    expect(new TextDecoder().decode(result)).toBe("abcd");
  });

  it("cancels a stream as soon as accumulated chunks exceed the limit", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(3));
      },
      cancel() {
        cancelled = true;
      },
    });

    await expect(readBodyWithLimit(body, 4)).rejects.toMatchObject({ category: "body-too-large" });
    expect(cancelled).toBe(true);
  });

  it("cancels an over-limit declared response without consuming its stream", async () => {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull() {
        pulls++;
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(body, { headers: { "content-length": "5" } });

    await expect(readResponseWithLimit(response, 4)).rejects.toMatchObject({ category: "body-too-large" });
    expect(cancelled).toBe(true);
    expect(pulls).toBe(0);
  });

  it("maps stream failures to a safe category", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("sensitive stream detail"));
      },
    });

    await expect(readBodyWithLimit(body, 4)).rejects.toMatchObject({
      category: "body-read-failed",
      message: "body-read-failed",
    });
  });
});
