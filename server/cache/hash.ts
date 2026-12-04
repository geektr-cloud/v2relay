export async function sha256Hex(body: ArrayBuffer | Uint8Array | string): Promise<string> {
  let input: ArrayBuffer;
  if (typeof body === "string") {
    const encoded = new TextEncoder().encode(body);
    input = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer;
  } else if (body instanceof Uint8Array) {
    input = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
  } else {
    input = body;
  }
  const digest = await crypto.subtle.digest("SHA-256", input);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
