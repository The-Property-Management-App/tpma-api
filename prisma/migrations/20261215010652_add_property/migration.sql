-- CreateEnum
CREATE TYPE "RatePeriod" AS ENUM ('MONTH', 'NIGHT');

-- CreateTable
CREATE TABLE "Property" (
    "id" TEXT NOT NULL,
    "org" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "rateCents" INTEGER NOT NULL,
    "ratePeriod" "RatePeriod" NOT NULL,
    "beds" INTEGER NOT NULL,
    "baths" DOUBLE PRECISION NOT NULL,
    "sqft" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "imagePath" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Property_org_idx" ON "Property"("org");
