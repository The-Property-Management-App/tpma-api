-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "ownerSub" TEXT;

-- CreateIndex
CREATE INDEX "Property_ownerSub_idx" ON "Property"("ownerSub");
