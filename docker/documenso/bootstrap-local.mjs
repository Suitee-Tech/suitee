// Bootstrap idempotente para o Documenso (dev local e self-hosted em produção).
// Quando `DOCUMENSO_BOOTSTRAP_API_KEY` está configurada e o ambiente é dev ou
// `DOCUMENSO_AUTO_BOOTSTRAP=true`, garante usuário admin real (ignorando contas
// internas `serviceaccount@` / `deleted-account@` criadas pelas migrations),
// organização/time pessoal, ApiToken com o mesmo hash SHA-512 e Webhook interno
// apontando para o toca-signature.
import crypto from "node:crypto";

const envName = (process.env.DOCUMENSO_ENV || "development").trim().toLowerCase();
const autoBootstrap = (process.env.DOCUMENSO_AUTO_BOOTSTRAP || "").trim().toLowerCase() === "true";
const rawApiKey = (process.env.DOCUMENSO_BOOTSTRAP_API_KEY || "").trim();
const webhookUrl = (
  process.env.DOCUMENSO_BOOTSTRAP_WEBHOOK_URL || "http://toca-signature:8093/webhooks/documenso"
).trim();
const webhookSecret = (process.env.DOCUMENSO_BOOTSTRAP_WEBHOOK_SECRET || "").trim();

if ((!["development", "local", "dev", "test"].includes(envName) && !autoBootstrap) || !rawApiKey) {
  process.exit(0);
}

const ADMIN_EMAIL = (process.env.DOCUMENSO_BOOTSTRAP_EMAIL || "admin@suitee.local").trim().toLowerCase();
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

function isServiceAccountEmail(email) {
  const normalized = (email || "").trim().toLowerCase();
  return (
    normalized.startsWith("serviceaccount@") ||
    normalized.startsWith("deleted-account@")
  );
}

async function main() {
  const { prisma } = await import("/app/apps/remix/build/server/hono/packages/prisma/index.js");
  const { hashString } = await import("/app/apps/remix/build/server/hono/packages/lib/server-only/auth/hash.js");
  const { createUser } = await import("/app/apps/remix/build/server/hono/packages/lib/server-only/user/create-user.js");
  const { createPersonalOrganisation } = await import(
    "/app/apps/remix/build/server/hono/packages/lib/server-only/organisation/create-organisation.js"
  );

  const hashedToken = hashString(rawApiKey);

  try {
    let user = await prisma.user.findFirst({
      where: { email: ADMIN_EMAIL },
      include: { ownedOrganisations: { include: { teams: true } } },
    });

    if (!user) {
      user = await prisma.user.findFirst({
        where: {
          AND: [
            { NOT: { email: { startsWith: "serviceaccount@" } } },
            { NOT: { email: { startsWith: "deleted-account@" } } },
          ],
        },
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
        console.log("[documenso-bootstrap] created admin user id=" + user.id + " email=" + user.email);
      }
    }

    if (!user) {
      console.warn("[documenso-bootstrap] unable to resolve or create bootstrap user");
      return;
    }

    const currentRoles = Array.isArray(user.roles) ? user.roles : [];
    if (!currentRoles.includes("ADMIN") || !user.emailVerified) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          roles: Array.from(new Set([...currentRoles, "ADMIN", "USER"])),
          ...(user.emailVerified ? {} : { emailVerified: new Date() }),
        },
      });
    }

    let teamId = user.ownedOrganisations?.[0]?.teams?.[0]?.id;
    if (!teamId) {
      await createPersonalOrganisation({ userId: user.id });
      user = await prisma.user.findFirst({
        where: { id: user.id },
        include: { ownedOrganisations: { include: { teams: true } } },
      });
      teamId = user?.ownedOrganisations?.[0]?.teams?.[0]?.id;
    }

    if (!teamId) {
      console.warn("[documenso-bootstrap] unable to resolve bootstrap team");
      return;
    }

    let existingToken = await prisma.apiToken.findFirst({
      where: { token: hashedToken },
      select: { id: true, teamId: true, userId: true },
    });

    if (!existingToken) {
      existingToken = await prisma.apiToken.create({
        data: {
          name: "suitee-local-dev",
          token: hashedToken,
          userId: user.id,
          teamId,
        },
      });
      console.log("[documenso-bootstrap] provisioned ApiToken id=" + existingToken.id + " teamId=" + teamId);
    } else if (existingToken.userId !== user.id || existingToken.teamId !== teamId) {
      const owner = await prisma.user.findUnique({
        where: { id: existingToken.userId },
        select: { email: true },
      });
      if (isServiceAccountEmail(owner?.email)) {
        existingToken = await prisma.apiToken.update({
          where: { id: existingToken.id },
          data: { userId: user.id, teamId },
          select: { id: true, teamId: true, userId: true },
        });
        console.log("[documenso-bootstrap] reassigned ApiToken id=" + existingToken.id + " to userId=" + user.id + " teamId=" + teamId);
      }
    }

    const existingWebhook =
      (await prisma.webhook.findFirst({ where: { webhookUrl, teamId } })) ||
      (await prisma.webhook.findFirst({ where: { webhookUrl } }));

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
      console.log("[documenso-bootstrap] provisioned Webhook -> " + webhookUrl);
    } else {
      const whOwner = await prisma.user.findUnique({
        where: { id: existingWebhook.userId },
        select: { email: true },
      });
      const shouldReassign = existingWebhook.teamId !== teamId && isServiceAccountEmail(whOwner?.email);
      if (shouldReassign || (webhookSecret && existingWebhook.secret !== webhookSecret) || !existingWebhook.enabled) {
        await prisma.webhook.update({
          where: { id: existingWebhook.id },
          data: {
            ...(shouldReassign ? { userId: user.id, teamId } : {}),
            secret: webhookSecret || null,
            enabled: true,
            eventTriggers: WEBHOOK_TRIGGERS,
          },
        });
        if (shouldReassign) {
          console.log("[documenso-bootstrap] reassigned Webhook id=" + existingWebhook.id + " to teamId=" + teamId);
        }
      }
    }
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[documenso-bootstrap] failed (non-fatal):", err);
  process.exit(0);
});
