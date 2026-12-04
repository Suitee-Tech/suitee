// Bootstrap idempotente de ambiente local para o Documenso.
// Quando `DOCUMENSO_BOOTSTRAP_API_KEY` está configurada em dev (`local`/`development`)
// e o token ainda não existe no banco recém-inicializado, cria usuário admin padrão,
// organização/time pessoal, ApiToken com o mesmo hash SHA-512 e Webhook interno
// apontando para o toca-signature. Nunca executa fora de desenvolvimento.
import crypto from "node:crypto";

const envName = (process.env.DOCUMENSO_ENV || "development").trim().toLowerCase();
const rawApiKey = (process.env.DOCUMENSO_BOOTSTRAP_API_KEY || "").trim();
const webhookUrl = (
  process.env.DOCUMENSO_BOOTSTRAP_WEBHOOK_URL || "http://toca-signature:8093/webhooks/documenso"
).trim();
const webhookSecret = (process.env.DOCUMENSO_BOOTSTRAP_WEBHOOK_SECRET || "").trim();

if (!["development", "local", "dev", "test"].includes(envName) || !rawApiKey) {
  process.exit(0);
}

const ADMIN_EMAIL = "admin@suitee.local";
const WEBHOOK_TRIGGERS = [
  "DOCUMENT_CREATED",
  "DOCUMENT_SENT",
  "DOCUMENT_OPENED",
  "DOCUMENT_SIGNED",
  "DOCUMENT_COMPLETED",
  "DOCUMENT_REJECTED",
  "DOCUMENT_CANCELLED",
  "RECIPIENT_EXPIRED",
  "DOCUMENT_RECIPIENT_COMPLETED",
];

async function main() {
  const { prisma } = await import("/app/apps/remix/build/server/hono/packages/prisma/index.js");
  const { hashString } = await import("/app/apps/remix/build/server/hono/packages/lib/server-only/auth/hash.js");
  const { createUser } = await import("/app/apps/remix/build/server/hono/packages/lib/server-only/user/create-user.js");

  const hashedToken = hashString(rawApiKey);

  try {
    let existingToken = await prisma.apiToken.findFirst({
      where: { token: hashedToken },
      select: { id: true, teamId: true, userId: true },
    });

    let user = await prisma.user.findFirst({
      where: { email: ADMIN_EMAIL },
      include: { ownedOrganisations: { include: { teams: true } } },
    });

    if (!user) {
      user = await prisma.user.findFirst({
        orderBy: { id: "asc" },
        include: { ownedOrganisations: { include: { teams: true } } },
      });
    }

    if (!user) {
      await createUser({
        name: "Suitee Admin",
        email: ADMIN_EMAIL,
        password: crypto.randomBytes(16).toString("hex"),
      });
      user = await prisma.user.findFirst({
        where: { email: ADMIN_EMAIL },
        include: { ownedOrganisations: { include: { teams: true } } },
      });
      if (user) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            roles: ["ADMIN", "USER"],
            emailVerified: new Date(),
          },
        });
      }
    }

    if (!user) {
      console.warn("[documenso-bootstrap] unable to resolve or create bootstrap user");
      return;
    }

    let teamId = user.ownedOrganisations?.[0]?.teams?.[0]?.id;
    if (!teamId) {
      const anyTeam = await prisma.team.findFirst({ orderBy: { id: "asc" } });
      teamId = anyTeam?.id;
    }

    if (!teamId) {
      console.warn("[documenso-bootstrap] unable to resolve bootstrap team");
      return;
    }

    if (!existingToken) {
      existingToken = await prisma.apiToken.create({
        data: {
          name: "suitee-local-dev",
          token: hashedToken,
          userId: user.id,
          teamId,
        },
      });
      console.log("[documenso-bootstrap] provisioned local ApiToken id=" + existingToken.id + " teamId=" + teamId);
    }

    const existingWebhook = await prisma.webhook.findFirst({
      where: { webhookUrl, teamId },
    });
    if (!existingWebhook) {
      await prisma.webhook.create({
        data: {
          id: "wh_suitee_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16),
          webhookUrl,
          eventTriggers: WEBHOOK_TRIGGERS,
          secret: webhookSecret || null,
          enabled: true,
          userId: user.id,
          teamId,
        },
      });
      console.log("[documenso-bootstrap] provisioned local Webhook -> " + webhookUrl);
    } else if (webhookSecret && existingWebhook.secret !== webhookSecret) {
      await prisma.webhook.update({
        where: { id: existingWebhook.id },
        data: { secret: webhookSecret, enabled: true, eventTriggers: WEBHOOK_TRIGGERS },
      });
    }
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[documenso-bootstrap] failed (non-fatal):", err);
  process.exit(0);
});
