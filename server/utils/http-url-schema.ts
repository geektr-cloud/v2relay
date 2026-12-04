import { z } from "zod";

export const httpUrl = z.url().refine(
  (value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "http:" || protocol === "https:";
    } catch {
      return false;
    }
  },
  { message: "URL must use http or https" },
);

export const trimmedHttpUrl = z.string().trim().pipe(httpUrl);
