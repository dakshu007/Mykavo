-- Reviews left inside MyKavo (docs/REVIEWS.md), and when each person was asked.
CREATE TABLE "product_review" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "text" TEXT,
    "canPublish" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "credits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_review_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_review_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE UNIQUE INDEX "product_review_userId_key" ON "product_review"("userId");
CREATE INDEX "product_review_createdAt_idx" ON "product_review"("createdAt" DESC);

CREATE TABLE "review_ask" (
    "userId" TEXT NOT NULL,
    "askedAt" TIMESTAMP(3),
    "closes" INTEGER NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "review_ask_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "product_review" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "review_ask" ENABLE ROW LEVEL SECURITY;
