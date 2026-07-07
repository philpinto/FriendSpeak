ALTER TABLE "User" ADD COLUMN "disabledAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "lastSeenAt" TIMESTAMP(3);

CREATE INDEX "User_disabledAt_idx" ON "User"("disabledAt");
CREATE INDEX "User_lastSeenAt_idx" ON "User"("lastSeenAt");
