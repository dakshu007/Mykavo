-- Ask Kavo keeps conversations in the person's browser; the server copy is a
-- 24-hour working copy (deleted by updatedAt). Question quotas move to a
-- content-free log so deleting conversations never resets them.

CREATE TABLE "ask_question_log" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ask_question_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ask_question_log_workspaceId_createdAt_idx" ON "ask_question_log"("workspaceId", "createdAt");
CREATE INDEX "ask_conversation_updatedAt_idx" ON "ask_conversation"("updatedAt");

ALTER TABLE "ask_question_log" ENABLE ROW LEVEL SECURITY;
