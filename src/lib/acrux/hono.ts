import type { ClientResponse } from "hono/client";
import type { ContentfulStatusCode, SuccessStatusCode } from "hono/utils/http-status";

type JsonResponse = ClientResponse<unknown, ContentfulStatusCode, "json">;
type ErrorStatusCode = Exclude<ContentfulStatusCode, SuccessStatusCode>;
type SuccessData<Response> =
  Response extends ClientResponse<infer Dto, infer Status, "json">
    ? Status extends ErrorStatusCode
      ? never
      : Dto
    : never;

export const useResponse = <Response extends JsonResponse, Out = SuccessData<Response>>(
  response: Promise<Response>,
  transform: (dto: SuccessData<Response>) => Out = (dto) => dto as unknown as Out,
) => {
  // zValidator exposes exact 400 responses in the route type; existing callers consume success data only.
  return response.then((r) => r.json() as Promise<SuccessData<Response>>).then(transform);
};

export const useHonoApi = <
  Response extends JsonResponse,
  Out = SuccessData<Response>,
  Arg extends unknown[] = unknown[],
>(
  api: (...args: Arg) => Promise<Response>,
  transform: (dto: SuccessData<Response>) => Out = (dto) => dto as unknown as Out,
) => {
  return (...args: Parameters<typeof api>) => useResponse(api(...args), transform);
};
