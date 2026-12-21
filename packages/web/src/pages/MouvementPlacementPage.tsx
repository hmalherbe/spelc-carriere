import { useEffect, useMemo, useState } from "react";
import { api, type AffectationMouvement } from "../api.js";
import { useCampagneSelection } from "../CampagneContext.js";
import { formatPrenom } from "../format.js";

const STATUT_LABEL: Record<AffectationMouvement["statut"], string> = {
  PROPOSE_ALGO: "Proposé (calculé)",
  RETENU_CCMA: "Retenu par la CCMA/CCMI",
  ACCEPTE: "Accepté par le chef d'établissement",
  REFUSE: "Refusé",
  NOTIFIE: "Notifié au maître",
};

/** Placement proposé — calculé par computeMouvementPlacement (@spelc/domain) à partir des vœux, du
 * code de priorité et des avis défavorables des chefs d'établissement. Simulation/aide à la
 * décision, jamais la décision finale : chaque ligne reste éditable à la main (voir
 * AffectationMouvement.manuel), pour suivre le résultat réel une fois connu. */
export function MouvementPlacementPage() {
  const { candidates: campagnes, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [affectations, setAffectations] = useState<AffectationMouvement[]>([]);
  const [loading, setLoading] = useState(false);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCompute, setLastCompute] = useState<{ placed: number; postesNonPourvus: number } | null>(null);

  function load() {
    if (!campagneId) {
      setAffectations([]);
      return;
    }
    setLoading(true);
    api
      .mouvementPlacement(campagneId)
      .then(setAffectations)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [campagneId]);

  const affectationsTriees = useMemo(() => {
    return [...affectations].sort((a, b) => {
      const disciplineA = a.poste.disciplineLibelle ?? a.poste.disciplineCode ?? "";
      const disciplineB = b.poste.disciplineLibelle ?? b.poste.disciplineCode ?? "";
      if (disciplineA !== disciplineB) return disciplineA.localeCompare(disciplineB);
      const etablissementA = a.poste.etablissement.nom;
      const etablissementB = b.poste.etablissement.nom;
      if (etablissementA !== etablissementB) return etablissementA.localeCompare(etablissementB);
      return a.poste.numeroPoste.localeCompare(b.poste.numeroPoste, undefined, { numeric: true });
    });
  }, [affectations]);

  async function compute() {
    if (!campagneId) return;
    setComputing(true);
    setError(null);
    try {
      const result = await api.computeMouvementPlacement(campagneId);
      setLastCompute(result);
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setComputing(false);
    }
  }

  async function updateStatut(id: string, statut: AffectationMouvement["statut"]) {
    await api.updateMouvementAffectation(id, statut);
    load();
  }

  return (
    <div className="import-page">
      <section className="card">
        <h2>Placement proposé</h2>
        {campagnes.length === 0 && <p className="hint">Aucune campagne de mouvement pour l'année scolaire sélectionnée.</p>}
        <p className="hint">
          Calculé à partir des vœux, du code de priorité (A1 à E4) et des avis défavorables des chefs d'établissement — une simulation,
          jamais la décision finale de la CCMA/CCMI. Un recalcul ne touche jamais une ligne déjà corrigée à la main ci-dessous.
        </p>
        {campagneId && (
          <button type="button" onClick={compute} disabled={computing}>
            {computing ? "Calcul en cours..." : "Calculer le placement"}
          </button>
        )}
        {lastCompute && (
          <p className="hint">
            {lastCompute.placed} candidat(s) placé(s), {lastCompute.postesNonPourvus} poste(s) non pourvu(s) par ce calcul.
          </p>
        )}
        {error && <p className="error-text">{error}</p>}
      </section>

      {campagneId && (
        <section className="card">
          {loading ? (
            <p>Chargement...</p>
          ) : affectations.length === 0 ? (
            <p className="hint">Aucun placement calculé pour l'instant.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Discipline</th>
                  <th>Établissement / poste</th>
                  <th>Candidat</th>
                  <th>Priorité</th>
                  <th>Rang global</th>
                  <th>Statut</th>
                  <th>Corrigé à la main</th>
                </tr>
              </thead>
              <tbody>
                {affectationsTriees.map((a) => (
                  <tr key={a.id}>
                    <td>{a.poste.disciplineLibelle ?? a.poste.disciplineCode ?? "—"}</td>
                    <td>
                      {a.poste.etablissement.nom} — poste {a.poste.numeroPoste}
                    </td>
                    <td>
                      {a.candidature.nomUsage} {formatPrenom(a.candidature.prenom)}
                    </td>
                    <td>{a.candidature.codePriorite}</td>
                    <td>{a.rangPriorite}</td>
                    <td>
                      <select value={a.statut} onChange={(e) => updateStatut(a.id, e.target.value as AffectationMouvement["statut"])}>
                        {Object.entries(STATUT_LABEL).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className={`badge ${a.manuel ? "badge-auto_confirmed" : "badge-non_adherent"}`}>{a.manuel ? "Oui" : "Non"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
