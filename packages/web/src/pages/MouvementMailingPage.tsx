import { useEffect, useMemo, useState } from "react";
import {
  api,
  downloadBlob,
  type MailingLogEntry,
  type MailingPreview,
  type MouvementMailingKind,
  type MouvementMailingRecipient,
  type MouvementMailingSendResult,
} from "../api.js";
import { useCampagneSelection } from "../CampagneContext.js";
import { formatPrenom } from "../format.js";

/**
 * Mailing Mouvement des enseignants — deux envois distincts (voir MailingLog.kind,
 * MOUVEMENT_CODIFICATION/MOUVEMENT_RESULTAT, schema.prisma) : "codification" (code de priorité A1 à
 * E4 et ancienneté retenue) et "résultat" — le résultat OFFICIEL à l'issue de la dernière CCMA/CCMI
 * du mouvement (poste attribué, ou son absence), annoncé factuellement, jamais comme une simulation
 * (confirmé par l'union, 2026-12-21) : à envoyer une fois le placement vérifié/corrigé pour refléter
 * la décision réelle de la commission (voir AffectationMouvement.manuel, schema.prisma). Aucun
 * rapprochement adhérent pour ce module (voir CandidatureMouvement.email's doc comment) — l'adresse
 * se saisit directement ici, pas de distinction adhérent/non-adhérent ni de désabonnement.
 */
export function MouvementMailingPage() {
  const { candidates: campagnes, campagneId } = useCampagneSelection(["MOUVEMENT"]);
  const [kind, setKind] = useState<MouvementMailingKind>("codification");
  const [recipients, setRecipients] = useState<MouvementMailingRecipient[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ candidatureId: string; data: MailingPreview } | null>(null);
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<MouvementMailingSendResult | null>(null);
  const [mailingLog, setMailingLog] = useState<MailingLogEntry[]>([]);
  const [editingEmailId, setEditingEmailId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [generatingText, setGeneratingText] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  function refresh() {
    if (!campagneId) {
      setRecipients([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    Promise.all([api.mouvementMailingEligible(campagneId, kind), api.mouvementMailingLog(campagneId, kind)])
      .then(([r, log]) => {
        setRecipients(r);
        setMailingLog(log);
        setSelected(new Set());
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(refresh, [campagneId, kind]);

  const selectableIds = useMemo(() => recipients.filter((r) => r.email).map((r) => r.candidatureId), [recipients]);
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));

  function toggle(candidatureId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(candidatureId)) next.delete(candidatureId);
      else next.add(candidatureId);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectableIds));
  }

  async function openPreview(candidatureId: string) {
    if (!campagneId) return;
    setPreviewLoading(candidatureId);
    try {
      const data = await api.mouvementMailingPreview(campagneId, candidatureId, kind);
      setPreview({ candidatureId, data });
    } catch (e) {
      setError(String(e));
    } finally {
      setPreviewLoading(null);
    }
  }

  function startEditEmail(r: MouvementMailingRecipient) {
    setEditingEmailId(r.candidatureId);
    setEmailDraft(r.email ?? "");
    setEmailError(null);
  }

  async function saveEmail(candidatureId: string) {
    setSavingEmail(true);
    setEmailError(null);
    try {
      await api.updateMouvementCandidature(candidatureId, { email: emailDraft || null });
      setEditingEmailId(null);
      refresh();
    } catch (e) {
      setEmailError(String(e));
    } finally {
      setSavingEmail(false);
    }
  }

  async function send() {
    if (!campagneId || selected.size === 0) return;
    setSending(true);
    setSendResult(null);
    setError(null);
    try {
      const result = await api.mouvementMailingSend(campagneId, kind, Array.from(selected));
      setSendResult(result);
      refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  }

  async function generatePdf() {
    if (!campagneId || selected.size === 0) return;
    setGeneratingPdf(true);
    setPdfError(null);
    try {
      const blob = await api.mouvementMailingPdf(campagneId, kind, Array.from(selected));
      downloadBlob(blob, `mouvement-${kind}-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (e) {
      setPdfError(String(e));
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function generateText() {
    if (!campagneId || selected.size === 0) return;
    setGeneratingText(true);
    setTextError(null);
    try {
      const blob = await api.mouvementMailingText(campagneId, kind, Array.from(selected));
      downloadBlob(blob, `mouvement-${kind}-${new Date().toISOString().slice(0, 10)}.txt`);
    } catch (e) {
      setTextError(String(e));
    } finally {
      setGeneratingText(false);
    }
  }

  if (error) return <p className="error-text">{error}</p>;

  return (
    <div>
      <div className="toolbar">
        <h2>Mailing</h2>
        <select value={kind} onChange={(e) => setKind(e.target.value as MouvementMailingKind)}>
          <option value="codification">Codification (code de priorité)</option>
          <option value="resultat">Résultat du mouvement</option>
        </select>
      </div>
      {campagnes.length === 0 && <p className="hint">Aucune campagne de mouvement pour l'année scolaire sélectionnée.</p>}
      <p className="hint">
        {kind === "codification"
          ? "Informe chaque candidat de son code de priorité légal (A1 à E4) et de l'ancienneté retenue pour le départage."
          : "Communique à chaque candidat le résultat officiel à l'issue de la dernière CCMA/CCMI du mouvement : le poste qui lui est attribué, ou l'absence de poste."}
      </p>

      <div className="toolbar">
        <button type="button" className="secondary" onClick={generatePdf} disabled={selected.size === 0 || generatingPdf}>
          {generatingPdf ? "Génération en cours..." : "Générer PDF"}
        </button>
        <button type="button" onClick={send} disabled={selected.size === 0 || sending}>
          {sending ? "Envoi en cours..." : `Envoyer (${selected.size})`}
        </button>
        <button type="button" className="secondary" onClick={generateText} disabled={selected.size === 0 || generatingText}>
          {generatingText ? "Génération en cours..." : "Exporter en texte"}
        </button>
      </div>
      {pdfError && <p className="error-text">{pdfError}</p>}
      {textError && <p className="error-text">{textError}</p>}
      {sendResult && (
        <>
          <p className="hint">
            {sendResult.testMode && <strong>[Mode test] </strong>}
            {sendResult.sent} envoyé(s), {sendResult.failed} échec(s).
          </p>
          {sendResult.results
            .filter((r) => r.status === "FAILED")
            .map((r) => (
              <p key={r.candidatureId} className="error-text">
                {r.nomUsage} {formatPrenom(r.prenom)} : {r.error ?? "Erreur inconnue"}
              </p>
            ))}
        </>
      )}

      {loading ? (
        <p>Chargement...</p>
      ) : recipients.length === 0 ? (
        <p className="hint">Aucun candidat pour cette campagne.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
              </th>
              <th>Nom</th>
              <th>Prénom</th>
              {kind === "codification" ? (
                <th>Priorité</th>
              ) : (
                <th>Poste obtenu</th>
              )}
              <th>E-mail</th>
              <th>Dernier envoi</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {recipients.map((r) => (
              <tr key={r.candidatureId}>
                <td>
                  <input type="checkbox" checked={selected.has(r.candidatureId)} disabled={!r.email} onChange={() => toggle(r.candidatureId)} />
                </td>
                <td>{r.nomUsage}</td>
                <td>{formatPrenom(r.prenom)}</td>
                {kind === "codification" ? (
                  <td>{r.codePriorite}</td>
                ) : (
                  <td>
                    {r.postes.length === 0 ? (
                      <span className="hint">Aucun</span>
                    ) : (
                      r.postes.map((p, i) => (
                        <div key={i}>
                          {p.etablissementNom} — poste {p.numeroPoste} ({p.quotiteHeures}h)
                        </div>
                      ))
                    )}
                  </td>
                )}
                <td>
                  {editingEmailId === r.candidatureId ? (
                    <div className="row-actions">
                      <input type="email" value={emailDraft} onChange={(e) => setEmailDraft(e.target.value)} placeholder="adresse@exemple.fr" autoFocus />
                      <button type="button" onClick={() => saveEmail(r.candidatureId)} disabled={savingEmail}>
                        {savingEmail ? "..." : "Enregistrer"}
                      </button>
                      <button type="button" className="secondary" onClick={() => setEditingEmailId(null)} disabled={savingEmail}>
                        Annuler
                      </button>
                      {emailError && <span className="error-text">{emailError}</span>}
                    </div>
                  ) : (
                    <div className="row-actions">
                      {r.email ?? <span className="error-text">Aucune adresse</span>}
                      <button type="button" className="secondary" onClick={() => startEditEmail(r)}>
                        {r.email ? "Modifier" : "Ajouter"}
                      </button>
                    </div>
                  )}
                </td>
                <td>
                  {r.lastStatus === "SENT" ? (
                    <span className="badge badge-promu_estime">Envoyé</span>
                  ) : r.lastStatus === "FAILED" ? (
                    <span className="badge badge-non_promu_estime">Échec</span>
                  ) : (
                    <span className="hint">—</span>
                  )}
                </td>
                <td>
                  <button type="button" className="secondary" onClick={() => openPreview(r.candidatureId)} disabled={previewLoading === r.candidatureId}>
                    {previewLoading === r.candidatureId ? "..." : "Aperçu"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {mailingLog.length > 0 && (
        <details style={{ marginTop: 24 }}>
          <summary>Historique des envois ({mailingLog.length})</summary>
          <table className="data-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Prénom</th>
                <th>E-mail</th>
                <th>Statut</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {mailingLog.map((log) => (
                <tr key={log.id}>
                  <td>{log.nom ?? "—"}</td>
                  <td>{log.prenom ? formatPrenom(log.prenom) : "—"}</td>
                  <td>{log.email}</td>
                  <td>{log.status === "SENT" ? "Envoyé" : `Échec${log.error ? ` (${log.error})` : ""}`}</td>
                  <td>{new Date(log.sentAt).toLocaleString("fr-FR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {preview && (
        <div className="modal-overlay" onClick={() => setPreview(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3>Aperçu de l'e-mail</h3>
              <button type="button" className="secondary" onClick={() => setPreview(null)}>
                Fermer
              </button>
            </div>
            <p className="hint">
              À : {preview.data.to ?? "—"} <br />
              Sujet : {preview.data.subject}
            </p>
            <div className="email-preview" dangerouslySetInnerHTML={{ __html: preview.data.html }} />
          </div>
        </div>
      )}
    </div>
  );
}
