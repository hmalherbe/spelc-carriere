-- AlterTable: CandidatureMouvement gains grade (texte libre, raw label de l'import académique —
-- sert d'indice pour vérifier/corriger la quotiteReferenceHeures déduite automatiquement).
ALTER TABLE "CandidatureMouvement" ADD COLUMN "grade" TEXT;
