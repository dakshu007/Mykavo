-- CreateTable
CREATE TABLE "account_deletion" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT,
    "feedback" TEXT,
    "plan" TEXT NOT NULL,
    "websites" INTEGER NOT NULL DEFAULT 0,
    "accountAgeDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_deletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_deletion_createdAt_idx" ON "account_deletion"("createdAt" DESC);

ALTER TABLE "account_deletion" ENABLE ROW LEVEL SECURITY;
