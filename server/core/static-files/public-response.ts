/** Force active content to download while preserving the cached representation's metadata. */
export function createPublicStaticFileBodyResponse(response: Response): Response {
  response.headers.set("content-disposition", "attachment");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("content-security-policy", "sandbox; default-src 'none'");
  return response;
}
