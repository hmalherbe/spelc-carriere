import { useEffect, useMemo, useState } from "react";
import { api, type AffectationMouvement, type CandidatureMouvement } from "../api.js";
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
 * code de priorité, des avis défavorables des chefs d'établissement, et de la quotité horaire d'un
 * candidat (il peut détenir PLUSIEURS postes dont la somme ne dépasse jamais sa quotité de
 * référence — service partagé, confirmé par l'union, 2026-12-21 ; voir la colonne "Hors vœu" pour un
 * complément de service que le candidat n'avait pas demandé). Simulation/aide à la décision, jamais
 * la décision finale : chaque ligne reste éditable à la main (voir AffectationMouvement.manuel),
 * pour suivre le résultat réel une fois connu. */
export function MouvementPlacementPage() {
  const { candidates: campagnes, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [affectations, setAffectations] = useState<AffectationMouvement[]>([]);
  const [candidatures, setCandidatures] = useState<CandidatureMouvement[]>([]);
  const [loading, setLoading] = useState(false);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCompute, setLastCompute] = useState<{ placed: number; postesNonPourvus: number } | null>(null);

  const [disciplineFilter, setDisciplineFilter] = useState("");
  const [etablissementFilter, setEtablissementFilter] = useState("");
  const [candidatFilter, setCandidatFilter] = useState("");
  const [prioriteFilter, setPrioriteFilter] = useState("");
  const [statutFilter, setStatutFilter] = useState("");
  const [manuelFilter, setManuelFilter] = useState<"" | "oui" | "non">("");

  function load() {
    if (!campagneId) {
      setAffectations([]);
      setCandidatures([]);
      return;
    }
    setLoading(true);
    Promise.all([api.mouvementPlacement(campagneId), api.mouvementCandidatures(campagneId)])
      .then(([a, c]) => {
        setAffectations(a);
        setCandidatures(c);
      })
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

  const disciplinesDisponibles = useMemo(() => {
    const set = new Set(affectations.map((a) => a.poste.disciplineLibelle ?? a.poste.disciplineCode).filter((d): d is string => !!d));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [affectations]);

  const prioritesDisponibles = useMemo(() => {
    const set = new Set(affectations.map((a) => a.candidature.codePriorite));
    return [...set].sort();
  }, [affectations]);

  // Pour chaque candidat, la somme des quotiteHeures qu'il détient déjà sur CE calcul — sert à
  // exclure, dans la liste déroulante "Candidat" d'une ligne, quiconque dépasserait sa quotité de
  // référence en prenant aussi ce poste (il peut en revanche détenir plusieurs postes, y compris
  // dans des établissements différents — service partagé, confirmé par l'union, 2026-12-21).
  const heuresTotalesParCandidat = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of affectations) map.set(a.candidature.id, (map.get(a.candidature.id) ?? 0) + a.poste.quotiteHeures);
    return map;
  }, [affectations]);

  function candidatsSelectionnablesPour(affectation: AffectationMouvement): CandidatureMouvement[] {
    const disciplinePoste = affectation.poste.disciplineCode;
    return candidatures.filter((c) => {
      if (c.id === affectation.candidature.id) return true; // toujours garder la valeur actuelle
      if (disciplinePoste && c.disciplineCode && c.disciplineCode !== disciplinePoste) return false;
      const heuresDejaDetenues = heuresTotalesParCandidat.get(c.id) ?? 0;
      return heuresDejaDetenues + affectation.poste.quotiteHeures <= c.quotiteReferenceHeures;
    });
  }

  const affectationsFiltrees = useMemo(() => {
    const etabQuery = etablissementFilter.trim().toLowerCase();
    const candidatQuery = candidatFilter.trim().toLowerCase();
    return affectationsTriees.filter((a) => {
      const discipline = a.poste.disciplineLibelle ?? a.poste.disciplineCode ?? "";
      if (disciplineFilter && discipline !== disciplineFilter) return false;
      if (etabQuery && !a.poste.etablissement.nom.toLowerCase().includes(etabQuery)) return false;
      if (candidatQuery && !`${a.candidature.nomUsage} ${a.candidature.prenom}`.toLowerCase().includes(candidatQuery)) return false;
      if (prioriteFilter && a.candidature.codePriorite !== prioriteFilter) return false;
      if (statutFilter && a.statut !== statutFilter) return false;
      if (manuelFilter === "oui" && !a.manuel) return false;
      if (manuelFilter === "non" && a.manuel) return false;
      return true;
    });
  }, [affectationsTriees, disciplineFilter, etablissementFilter, candidatFilter, prioriteFilter, statutFilter, manuelFilter]);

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
    await api.updateMouvementAffectation(id, { statut });
    load();
  }

  async function updateCandidat(id: string, candidatureId: string) {
    setError(null);
    try {
      await api.updateMouvementAffectation(id, { candidatureId });
      load();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="import-page">
      <section className="card">
        <h2>Placement proposé</h2>
        {campagnes.length === 0 && <p className="hint">Aucune campagne de mouvement pour l'année scolaire sélectionnée.</p>}
        <p className="hint">
          Calculé à partir des vœux, du code de priorité (A1 à E4), des avis défavorables des chefs d'établissement et de la quotité
          horaire (un candidat peut détenir plusieurs postes, en service partagé, sans jamais dépasser sa quotité de référence) — une
          simulation, jamais la décision finale de la CCMA/CCMI. Un recalcul ne touche jamais une ligne déjà corrigée à la main
          ci-dessous.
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
            <>
              <p className="hint">
                {affectationsFiltrees.length} / {affectations.length} ligne(s)
              </p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>
                      Discipline
                      <br />
                      <select value={disciplineFilter} onChange={(e) => setDisciplineFilter(e.target.value)} style={{ marginTop: 4, fontWeight: "normal", textTransform: "none" }}>
                        <option value="">Toutes</option>
                        {disciplinesDisponibles.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th>
                      Établissement / poste
                      <br />
                      <input
                        type="text"
                        value={etablissementFilter}
                        onChange={(e) => setEtablissementFilter(e.target.value)}
                        placeholder="Filtrer..."
                        style={{ marginTop: 4, fontWeight: "normal", textTransform: "none", width: "90%" }}
                      />
                    </th>
                    <th>
                      Candidat
                      <br />
                      <input
                        type="text"
                        value={candidatFilter}
                        onChange={(e) => setCandidatFilter(e.target.value)}
                        placeholder="Filtrer..."
                        style={{ marginTop: 4, fontWeight: "normal", textTransform: "none", width: "90%" }}
                      />
                    </th>
                    <th>
                      Priorité
                      <br />
                      <select value={prioriteFilter} onChange={(e) => setPrioriteFilter(e.target.value)} style={{ marginTop: 4, fontWeight: "normal", textTransform: "none" }}>
                        <option value="">Toutes</option>
                        {prioritesDisponibles.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th>Rang global</th>
                    <th>
                      Statut
                      <br />
                      <select value={statutFilter} onChange={(e) => setStatutFilter(e.target.value)} style={{ marginTop: 4, fontWeight: "normal", textTransform: "none" }}>
                        <option value="">Tous</option>
                        {Object.entries(STATUT_LABEL).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th>
                      Corrigé à la main
                      <br />
                      <select
                        value={manuelFilter}
                        onChange={(e) => setManuelFilter(e.target.value as "" | "oui" | "non")}
                        style={{ marginTop: 4, fontWeight: "normal", textTransform: "none" }}
                      >
                        <option value="">Tous</option>
                        <option value="oui">Oui</option>
                        <option value="non">Non</option>
                      </select>
                    </th>
                    <th>Quotité candidat</th>
                    <th>Hors vœu</th>
                  </tr>
                </thead>
                <tbody>
                  {affectationsFiltrees.map((a) => (
                    <tr key={a.id}>
                      <td>{a.poste.disciplineLibelle ?? a.poste.disciplineCode ?? "—"}</td>
                      <td>
                        {a.poste.etablissement.nom} — poste {a.poste.numeroPoste} ({a.poste.quotiteHeures}h)
                      </td>
                      <td>
                        <select value={a.candidature.id} onChange={(e) => updateCandidat(a.id, e.target.value)}>
                          {candidatsSelectionnablesPour(a).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nomUsage} {formatPrenom(c.prenom)} ({c.codePriorite})
                            </option>
                          ))}
                        </select>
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
                      <td>
                        {heuresTotalesParCandidat.get(a.candidature.id) ?? 0}h / {a.candidature.quotiteReferenceHeures}h
                      </td>
                      <td>{a.horsVoeu && <span className="badge badge-non_adherent">Complément</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      )}
    </div>
  );
}
