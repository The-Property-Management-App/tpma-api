-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- Seed reference orgs before the foreign key is added
INSERT INTO "Organization" ("id", "name", "updatedAt") VALUES ('havenwood', 'Havenwood', NOW()), ('palmetto-pearl', 'Palmetto & Pearl', NOW());

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_org_fkey" FOREIGN KEY ("org") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
