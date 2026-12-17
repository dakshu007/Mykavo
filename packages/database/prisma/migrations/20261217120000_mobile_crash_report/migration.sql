-- CreateTable
CREATE TABLE "mobile_crash_report" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT NOT NULL,
    "screen" TEXT,
    "appVersion" TEXT,
    "os" TEXT,
    "trail" JSONB,
    "occurredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mobile_crash_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mobile_crash_report_createdAt_idx" ON "mobile_crash_report"("createdAt");

ALTER TABLE "mobile_crash_report" ENABLE ROW LEVEL SECURITY;
