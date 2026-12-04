const TOKEN_PREFIX = "v2r_";
const TOKEN_BYTES = 32;

const base64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
};

export const generateManagementApiToken = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  return `${TOKEN_PREFIX}${base64Url(bytes)}`;
};

export const isManagementApiToken = (value: string): boolean => /^v2r_[A-Za-z0-9_-]{43}$/.test(value);

export const hashManagementApiToken = async (token: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));

export const hashManagementApiTokenHex = async (token: string): Promise<string> => {
  const hash = await hashManagementApiToken(token);
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const fromHex = (value: string): Uint8Array => {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
};

export const verifyManagementApiToken = async (token: string, expectedHex: string): Promise<boolean> => {
  if (!isManagementApiToken(token) || !/^[0-9a-f]{64}$/.test(expectedHex)) return false;
  const [provided, expected] = await Promise.all([hashManagementApiToken(token), fromHex(expectedHex)]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (left: ArrayBufferView, right: ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(provided, expected);
  }
  // Node-based unit tests may not expose the Workers timingSafeEqual extension.
  let difference = 0;
  for (let index = 0; index < provided.length; index += 1) {
    difference |= (provided[index] ?? 0) ^ (expected[index] ?? 0);
  }
  return difference === 0;
};
