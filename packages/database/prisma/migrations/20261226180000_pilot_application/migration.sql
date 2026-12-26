-- The free Pro offer (docs/FREE_PRO_OFFER.md): one row per person who applied.
CREATE TABLE "pilot_application" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "website" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "source" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "approvalEmailSentAt" TIMESTAMP(3),
    "grantedAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "workspaceId" TEXT,

    CONSTRAINT "pilot_application_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pilot_application_email_key" ON "pilot_application"("email");
CREATE INDEX "pilot_application_status_requestedAt_idx" ON "pilot_application"("status", "requestedAt" DESC);

ALTER TABLE "pilot_application" ENABLE ROW LEVEL SECURITY;
