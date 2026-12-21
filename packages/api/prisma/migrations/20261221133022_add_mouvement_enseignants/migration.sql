-- CreateEnum
CREATE TYPE "PosteStatut" AS ENUM ('VACANT', 'SUSCEPTIBLE_VACANT');

-- CreateEnum
CREATE TYPE "CodePriorite" AS ENUM ('A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3', 'D1', 'D2', 'D3', 'E1', 'E2', 'E3', 'E4');

-- CreateEnum
CREATE TYPE "AvisValue" AS ENUM ('FAVORABLE', 'DEFAVORABLE');

-- CreateEnum
CREATE TYPE "AffectationStatut" AS ENUM ('PROPOSE_ALGO', 'RETENU_CCMA', 'ACCEPTE', 'REFUSE', 'NOTIFIE');

-- AlterEnum
ALTER TYPE "CampagneNature" ADD VALUE 'MOUVEMENT';

-- AlterEnum
ALTER TYPE "CampagneType" ADD VALUE 'MOUVEMENT';

-- CreateTable
CREATE TABLE "Etablissement" (
    "codeUai" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "commune" TEXT,
    "departement" TEXT,

    CONSTRAINT "Etablissement_pkey" PRIMARY KEY ("codeUai")
);

-- CreateTable
CREATE TABLE "Poste" (
    "id" TEXT NOT NULL,
    "campagneId" TEXT NOT NULL,
    "etablissementId" TEXT NOT NULL,
    "numeroPoste" TEXT NOT NULL,
    "disciplineCode" TEXT,
    "disciplineLibelle" TEXT,
    "quotite" DOUBLE PRECISION NOT NULL,
    "statut" "PosteStatut" NOT NULL,
    "motif" TEXT,
    "reserveChefEtablissement" BOOLEAN NOT NULL DEFAULT false,
    "profilRequis" TEXT,

    CONSTRAINT "Poste_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidatureMouvement" (
    "id" TEXT NOT NULL,
    "campagneId" TEXT NOT NULL,
    "teacherId" TEXT,
    "nomUsage" TEXT NOT NULL,
    "prenom" TEXT NOT NULL,
    "codePriorite" "CodePriorite" NOT NULL,
    "ancienneteJours" INTEGER NOT NULL,
    "disciplineCode" TEXT,
    "estEnseignantPublic" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CandidatureMouvement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoeuMouvement" (
    "id" TEXT NOT NULL,
    "candidatureId" TEXT NOT NULL,
    "posteId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,

    CONSTRAINT "VoeuMouvement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvisChefEtablissement" (
    "id" TEXT NOT NULL,
    "posteId" TEXT NOT NULL,
    "candidatureId" TEXT NOT NULL,
    "classement" INTEGER,
    "avis" "AvisValue",
    "motifRefus" TEXT,

    CONSTRAINT "AvisChefEtablissement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AffectationMouvement" (
    "id" TEXT NOT NULL,
    "posteId" TEXT NOT NULL,
    "candidatureId" TEXT NOT NULL,
    "statut" "AffectationStatut" NOT NULL DEFAULT 'PROPOSE_ALGO',
    "rangPriorite" INTEGER NOT NULL,
    "manuel" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AffectationMouvement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Poste_campagneId_idx" ON "Poste"("campagneId");

-- CreateIndex
CREATE UNIQUE INDEX "Poste_campagneId_etablissementId_numeroPoste_key" ON "Poste"("campagneId", "etablissementId", "numeroPoste");

-- CreateIndex
CREATE INDEX "CandidatureMouvement_campagneId_teacherId_idx" ON "CandidatureMouvement"("campagneId", "teacherId");

-- CreateIndex
CREATE UNIQUE INDEX "VoeuMouvement_candidatureId_rang_key" ON "VoeuMouvement"("candidatureId", "rang");

-- CreateIndex
CREATE UNIQUE INDEX "VoeuMouvement_candidatureId_posteId_key" ON "VoeuMouvement"("candidatureId", "posteId");

-- CreateIndex
CREATE UNIQUE INDEX "AvisChefEtablissement_posteId_candidatureId_key" ON "AvisChefEtablissement"("posteId", "candidatureId");

-- CreateIndex
CREATE UNIQUE INDEX "AffectationMouvement_posteId_candidatureId_key" ON "AffectationMouvement"("posteId", "candidatureId");

-- AddForeignKey
ALTER TABLE "Poste" ADD CONSTRAINT "Poste_campagneId_fkey" FOREIGN KEY ("campagneId") REFERENCES "Campagne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Poste" ADD CONSTRAINT "Poste_etablissementId_fkey" FOREIGN KEY ("etablissementId") REFERENCES "Etablissement"("codeUai") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidatureMouvement" ADD CONSTRAINT "CandidatureMouvement_campagneId_fkey" FOREIGN KEY ("campagneId") REFERENCES "Campagne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidatureMouvement" ADD CONSTRAINT "CandidatureMouvement_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoeuMouvement" ADD CONSTRAINT "VoeuMouvement_candidatureId_fkey" FOREIGN KEY ("candidatureId") REFERENCES "CandidatureMouvement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoeuMouvement" ADD CONSTRAINT "VoeuMouvement_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "Poste"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisChefEtablissement" ADD CONSTRAINT "AvisChefEtablissement_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "Poste"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisChefEtablissement" ADD CONSTRAINT "AvisChefEtablissement_candidatureId_fkey" FOREIGN KEY ("candidatureId") REFERENCES "CandidatureMouvement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffectationMouvement" ADD CONSTRAINT "AffectationMouvement_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "Poste"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffectationMouvement" ADD CONSTRAINT "AffectationMouvement_candidatureId_fkey" FOREIGN KEY ("candidatureId") REFERENCES "CandidatureMouvement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
