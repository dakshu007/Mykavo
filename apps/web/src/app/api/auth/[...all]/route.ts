import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { withoutBrowserSession } from "@/lib/app-sign-in";

export const { GET, POST } = toNextJsHandler(async (request: Request) => withoutBrowserSession(await auth.handler(request)));
