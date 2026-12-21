import { useEffect, useMemo, useState } from "react";
import { api, type AvisChefEtablissement, type CandidatureMouvement, type Poste } from "../api.js";
import { useCampagneSelection } from "../CampagneContext.js";
import { formatPrenom } from "../format.js";

/** Avis et classement des chefs d'établissement, par poste — un (poste, candidat) par ligne, pour
 * chaque poste ayant au moins un candidat (dérivé des vœux). Saisie manuelle : le fichier Excel que
 * les circulaires décrivent est généré par l'autorité académique à partir des candidatures réelles
 * de l'année, pas un format statique qu'on puisse parser sans exemple réel. */
export function MouvementAvisPage() {
  const { candidates: campagnes, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [postes, setPostes] = useState<Poste[]>([]);
  const [candidatures, setCandidatures] = useState<CandidatureMouvement[]>([]);
  const [avis, setAvis] = useState<AvisChefEtablissement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  function load() {
    if (!campagneId) {
      setPostes([]);
      setCandidatures([]);
      setAvis([]);
      return;
    }
    setLoading(true);
    Promise.all([api.mouvementPostes(campagneId), api.mouvementCandidatures(campagneId), api.mouvementAvis(campagneId)])
      .then(([p, c, a]) => {
        setPostes(p);
        setCandidatures(c);
        setAvis(a);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [campagneId]);

  // Un (poste, candidature) par ligne, dérivé des vœux — c'est la liste que le chef d'établissement
  // classe réellement (voir circulaires, étape "Recueil des avis et du classement").
  const lignes = useMemo(() => {
    const avisByPair = new Map(avis.map((a) => [`${a.posteId}|${a.candidatureId}`, a]));
    const result: { poste: Poste; candidature: CandidatureMouvement; avis: AvisChefEtablissement | undefined }[] = [];
    for (const poste of postes) {
      for (const candidature of candidatures) {
        if (!candidature.voeux.some((v) => v.posteId === poste.id)) continue;
        result.push({ poste, candidature, avis: avisByPair.get(`${poste.id}|${candidature.id}`) });
      }
    }
    return result;
  }, [postes, candidatures, avis]);

  async function save(posteId: string, candidatureId: string, data: { classement?: number | null; avis?: "FAVORABLE" | "DEFAVORABLE" | null; motifRefus?: string | null }) {
    setSaving(`${posteId}|${candidatureId}`);
    try {
      await api.setMouvementAvis({ posteId, candidatureId, ...data });
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="import-page">
      <section className="card">
        <h2>Avis des chefs d'établissement</h2>
        {campagnes.length === 0 && <p className="hint">Aucune campagne de mouvement pour l'année scolaire sélectionnée.</p>}
        <p className="hint">
          Un classement et/ou un avis favorable/défavorable par poste et par candidat l'ayant souhaité — n'influence pas le calcul du
          placement proposé (seul un avis défavorable exclut ce poste pour ce candidat) ; une dérogation réelle de la CCMA/CCMI à l'ordre
          de priorité se corrige directement sur l'écran "Placement proposé".
        </p>
        {error && <p className="error-text">{error}</p>}
      </section>

      {campagneId && (
        <section className="card">
          {loading ? (
            <p>Chargement...</p>
          ) : lignes.length === 0 ? (
            <p className="hint">Aucun poste n'a encore de candidat (voir Candidatures &amp; vœux).</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Établissement / poste</th>
                  <th>Candidat</th>
                  <th>Priorité</th>
                  <th>Classement du chef</th>
                  <th>Avis</th>
                  <th>Motif de refus</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map(({ poste, candidature, avis: a }) => {
                  const key = `${poste.id}|${candidature.id}`;
                  return (
                    <tr key={key}>
                      <td>
                        {poste.etablissement.nom} — poste {poste.numeroPoste}
                      </td>
                      <td>
                        {candidature.nomUsage} {formatPrenom(candidature.prenom)}
                      </td>
                      <td>{candidature.codePriorite}</td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          style={{ width: 60 }}
                          defaultValue={a?.classement ?? ""}
                          disabled={saving === key}
                          onBlur={(e) => save(poste.id, candidature.id, { classement: e.target.value ? Number(e.target.value) : null })}
                        />
                      </td>
                      <td>
                        <select
                          value={a?.avis ?? ""}
                          disabled={saving === key}
                          onChange={(e) => save(poste.id, candidature.id, { avis: (e.target.value || null) as "FAVORABLE" | "DEFAVORABLE" | null })}
                        >
                          <option value="">(aucun)</option>
                          <option value="FAVORABLE">Favorable</option>
                          <option value="DEFAVORABLE">Défavorable</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="text"
                          defaultValue={a?.motifRefus ?? ""}
                          disabled={saving === key}
                          onBlur={(e) => save(poste.id, candidature.id, { motifRefus: e.target.value || null })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
