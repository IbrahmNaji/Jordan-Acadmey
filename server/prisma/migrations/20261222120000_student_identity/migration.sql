CREATE TYPE "StudentStatus" AS ENUM ('REGISTERED', 'ACTIVE', 'GRADUATED', 'WITHDRAWN', 'SUSPENDED');

CREATE TABLE "Student" (
    "id" TEXT NOT NULL,
    "studentNumber" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "status" "StudentStatus" NOT NULL DEFAULT 'REGISTERED',
    "dateOfBirth" DATE,
    "address" TEXT,
    "guardianName" TEXT,
    "guardianPhone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Student_studentNumber_key" ON "Student"("studentNumber");
CREATE UNIQUE INDEX "Student_enrollmentId_key" ON "Student"("enrollmentId");
CREATE INDEX "Student_status_createdAt_idx" ON "Student"("status", "createdAt");
ALTER TABLE "Student" ADD CONSTRAINT "Student_enrollmentId_fkey"
  FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
