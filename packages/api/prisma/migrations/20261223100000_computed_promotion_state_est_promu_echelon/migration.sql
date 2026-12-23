-- Ajoute "estPromuEchelon" (voir le commentaire du champ dans schema.prisma) et le rétro-calcule
-- pour chaque ligne déjà en base, en reproduisant exactement la règle de baStatus.ts
-- (arrivedThisEchelon = candidat BA ? toujours false : "proConfirmee") à partir de la
-- TeacherSnapshot correspondante. Sans ce rétro-calcul, toute campagne déjà importée resterait à
-- "false" partout tant qu'un enseignant n'y est pas réimporté/recalculé individuellement.
ALTER TABLE "ComputedPromotionState" ADD COLUMN "estPromuEchelon" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ComputedPromotionState" cps
SET "estPromuEchelon" = (
  ts."proConfirmee" = true
  AND NOT (
    ts."proTypePromotion" = 'BA'
    AND ts."echelonActuel" IN ('6', '06', '8', '08')
  )
)
FROM "TeacherSnapshot" ts
WHERE ts."teacherId" = cps."teacherId" AND ts."campagneId" = cps."campagneId";
