import type { Instrumentation } from "next";

/** Every unexpected server error ends up in the list on the platform's System page. */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("@/features/system/service");
  recordError(error, context.routePath);
};
