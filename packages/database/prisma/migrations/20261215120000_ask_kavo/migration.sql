-- Ask Kavo (ask.mykavo.app): conversations with MyKavo's AI website engineer.
-- Messages hold the Anthropic content blocks exactly as exchanged, so a
-- conversation can be replayed unchanged on the next turn.

CREATE TABLE "ask_conversation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "siteUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ask_conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ask_message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "fromPerson" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ask_message_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ask_conversation_userId_updatedAt_idx" ON "ask_conversation"("userId", "updatedAt");
CREATE INDEX "ask_conversation_workspaceId_createdAt_idx" ON "ask_conversation"("workspaceId", "createdAt");
CREATE INDEX "ask_message_conversationId_createdAt_idx" ON "ask_message"("conversationId", "createdAt");

ALTER TABLE "ask_conversation" ADD CONSTRAINT "ask_conversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ask_message" ADD CONSTRAINT "ask_message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ask_conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Like every table, readable only by the app's own database role: with row
-- level security on and no policies, Supabase's public API (anon and
-- authenticated keys) sees nothing.
ALTER TABLE "ask_conversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ask_message" ENABLE ROW LEVEL SECURITY;
