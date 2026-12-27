CREATE TYPE "GarageProductCategory" AS ENUM ('PART', 'OIL', 'OTHER');

CREATE TABLE "GarageExpense" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SYP',
    "description" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GarageExpense_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GarageExpense_occurredAt_idx" ON "GarageExpense"("occurredAt");
ALTER TABLE "GarageExpense" ADD CONSTRAINT "GarageExpense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GarageProduct" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "GarageProductCategory" NOT NULL DEFAULT 'PART',
    "unit" TEXT NOT NULL DEFAULT 'قطعة',
    "quantityOnHand" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "averageUnitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "salePrice" DECIMAL(12,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GarageProduct_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GarageProduct_isActive_category_idx" ON "GarageProduct"("isActive", "category");
ALTER TABLE "GarageProduct" ADD CONSTRAINT "GarageProduct_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GarageStockMovement" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "totalCost" DECIMAL(14,2) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GarageStockMovement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GarageStockMovement_productId_createdAt_idx" ON "GarageStockMovement"("productId", "createdAt");
ALTER TABLE "GarageStockMovement" ADD CONSTRAINT "GarageStockMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GarageProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GarageStockMovement" ADD CONSTRAINT "GarageStockMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GarageSale" (
    "id" TEXT NOT NULL,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "totalCost" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SYP',
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GarageSale_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GarageSale_soldAt_idx" ON "GarageSale"("soldAt");
ALTER TABLE "GarageSale" ADD CONSTRAINT "GarageSale_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GarageSaleLine" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "profit" DECIMAL(14,2) NOT NULL,
    CONSTRAINT "GarageSaleLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GarageSaleLine_saleId_idx" ON "GarageSaleLine"("saleId");
CREATE INDEX "GarageSaleLine_productId_idx" ON "GarageSaleLine"("productId");
ALTER TABLE "GarageSaleLine" ADD CONSTRAINT "GarageSaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "GarageSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GarageSaleLine" ADD CONSTRAINT "GarageSaleLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GarageProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
