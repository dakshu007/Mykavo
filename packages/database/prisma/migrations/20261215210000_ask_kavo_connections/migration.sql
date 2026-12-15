-- Ask Kavo (Beta) connections and approved actions. integration_credential holds
-- each workspace's encrypted Cloudflare, Netlify and GitHub tokens;
-- ask_proposal holds what Kavo proposed (a pull request, a cache purge, a
-- redeploy), which runs only after the person approves it.

-- CreateTable
CREATE TABLE "integration_credential" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "accountLabel" TEXT,
    "connectedById" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_credential_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ask_proposal" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "conversationId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "resultUrl" TEXT,
    "resultNumber" INTEGER,
    "error" TEXT,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ask_proposal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "integration_credential_workspaceId_provider_key" ON "integration_credential"("workspaceId", "provider");
CREATE INDEX "ask_proposal_workspaceId_createdAt_idx" ON "ask_proposal"("workspaceId", "createdAt");
ALTER TABLE "integration_credential" ADD CONSTRAINT "integration_credential_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ask_proposal" ADD CONSTRAINT "ask_proposal_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "integration_credential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ask_proposal" ENABLE ROW LEVEL SECURITY;
