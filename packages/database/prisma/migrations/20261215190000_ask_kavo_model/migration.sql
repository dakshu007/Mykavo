-- Ask Kavo: the model a conversation runs on (Pro and Agency can choose
-- between Claude Opus 5.5 and Claude Sonnet 5.5; other plans use Sonnet 5.5).
ALTER TABLE "ask_conversation" ADD COLUMN "model" TEXT;
