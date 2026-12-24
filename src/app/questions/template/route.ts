import { templateResponse } from "@/features/questions/template";

export const GET = (request: Request) => templateResponse("college", request);
