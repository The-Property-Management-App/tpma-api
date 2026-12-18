-- CreateEnum
CREATE TYPE "ServiceTaskType" AS ENUM ('MAINTENANCE', 'CLEANING');

-- CreateEnum
CREATE TYPE "ServiceTaskStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ServiceTaskPriority" AS ENUM ('NORMAL', 'HIGH');

-- CreateTable
CREATE TABLE "ServiceTask" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "type" "ServiceTaskType" NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "priority" "ServiceTaskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "ServiceTaskStatus" NOT NULL DEFAULT 'OPEN',
    "assignedTo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServiceTask_propertyId_idx" ON "ServiceTask"("propertyId");

-- CreateIndex
CREATE INDEX "ServiceTask_assignedTo_idx" ON "ServiceTask"("assignedTo");

-- AddForeignKey
ALTER TABLE "ServiceTask" ADD CONSTRAINT "ServiceTask_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
