-- Thumbs up or down on an Ask Kavo answer, without any of its text.
CREATE TABLE "ask_feedback" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "answer" INTEGER NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ask_feedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ask_feedback_userId_conversationId_answer_key" ON "ask_feedback"("userId", "conversationId", "answer");
CREATE INDEX "ask_feedback_workspaceId_createdAt_idx" ON "ask_feedback"("workspaceId", "createdAt");

ALTER TABLE "ask_feedback" ENABLE ROW LEVEL SECURITY;
