-- AlterTable: Etablissement gains optional GPS coordinates, used to rapprocher géographiquement les
-- compléments de service hors vœu (voir computeMouvementPlacement, @spelc/domain).
ALTER TABLE "Etablissement" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "Etablissement" ADD COLUMN "longitude" DOUBLE PRECISION;

-- AlterTable: Poste.quotite (fraction, 1 = temps plein) -> Poste.quotiteHeures (heures) — ce module
-- n'ayant pas encore de données réelles en production (2026-12-21), la conversion approximative
-- ci-dessous (fraction * 18) ne sert qu'à ne pas perdre les données de test existantes.
ALTER TABLE "Poste" ADD COLUMN "quotiteHeures" DOUBLE PRECISION;
UPDATE "Poste" SET "quotiteHeures" = "quotite" * 18;
ALTER TABLE "Poste" ALTER COLUMN "quotiteHeures" SET NOT NULL;
ALTER TABLE "Poste" DROP COLUMN "quotite";

-- AlterTable: CandidatureMouvement gains quotiteReferenceHeures (obligation réglementaire de
-- service — 15h agrégé, 18h certifié, 20h EPS, 36h documentaliste, confirmé par l'union,
-- 2026-12-21). Backfill à 18h (valeur la plus courante) pour les candidatures de test existantes.
ALTER TABLE "CandidatureMouvement" ADD COLUMN "quotiteReferenceHeures" INTEGER;
UPDATE "CandidatureMouvement" SET "quotiteReferenceHeures" = 18;
ALTER TABLE "CandidatureMouvement" ALTER COLUMN "quotiteReferenceHeures" SET NOT NULL;

-- AlterTable: AffectationMouvement gains horsVoeu (complément de service proposé par l'algorithme,
-- hors des vœux explicitement déclarés par le candidat).
ALTER TABLE "AffectationMouvement" ADD COLUMN "horsVoeu" BOOLEAN NOT NULL DEFAULT false;
