import { ValidationError, UnauthenticatedError } from "@/lib/errors";
import { requireEnv } from "@/lib/env";
import { verifyGithubSignature } from "@/lib/github-webhook";
import { readBody } from "@/lib/request-body";
import { routeHandlers } from "@/lib/route-handlers";

/** GitHub no envía avisos de más de 25 MB. */
const MAX_BODY_BYTES = 25 * 1024 * 1024;

/** Campos del aviso que se registran. El resto lleva datos personales de quien hace los commits. */
interface WebhookSummary {
  action?: string;
  repository?: { full_name?: string };
}

function parseBody(rawBody: Uint8Array): WebhookSummary {
  try {
    return JSON.parse(new TextDecoder().decode(rawBody)) ?? {};
  } catch {
    throw new ValidationError([{ field: "body", message: "Must be valid JSON." }]);
  }
}

/**
 * Recibe los avisos de la GitHub App. No lleva JWT: GitHub se identifica con la
 * firma del cuerpo. Por ahora solo los registra; ningún evento se procesa.
 */
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    POST: async (request, ctx) => {
      const secret = requireEnv("GITHUB_WEBHOOK_SECRET");
      const rawBody = await readBody(request, MAX_BODY_BYTES);
      if (!verifyGithubSignature(rawBody, request.headers.get("X-Hub-Signature-256"), secret)) {
        throw new UnauthenticatedError("The webhook signature is missing or invalid.");
      }

      const { action, repository } = parseBody(rawBody);
      ctx.log.info(
        {
          event: request.headers.get("X-GitHub-Event"),
          deliveryId: request.headers.get("X-GitHub-Delivery"),
          action,
          repository: repository?.full_name,
        },
        "GitHub webhook received",
      );
      return new Response(null, { status: 202 });
    },
  },
  { public: true },
);
