const API_BASE = "/api";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function getToken(): string | null {
  return localStorage.getItem("spelc_token");
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem("spelc_token", token);
  else localStorage.removeItem("spelc_token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(body.error ?? "Erreur inconnue", res.status);
  }
  // A 204 has no body at all — res.json() rejects on the empty string (not valid JSON), which
  // otherwise surfaced as a false error to the caller despite the request having succeeded (real
  // case: api.deleteElu, whose DELETE route returns a bare 204).
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Like `request`, but for multipart/form-data uploads — no Content-Type override, so the
 * browser sets the correct boundary itself. */
async function upload<T>(path: string, formData: FormData): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(body.error ?? "Erreur inconnue", res.status);
  }
  return res.json() as Promise<T>;
}

/** Like `request`, but for an endpoint whose success response is a binary file (e.g. a generated
 * PDF) rather than JSON — an error response is still JSON, same shape as every other route. */
async function requestBlob(path: string, options: RequestInit = {}): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(body.error ?? "Erreur inconnue", res.status);
  }
  return res.blob();
}

/** Triggers the browser's normal file-save flow for a blob fetched via the API — there's no <a
 * href> to the file (it was never at a URL, just a fetch response), so this fabricates a
 * throwaway one long enough to click. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "GESTIONNAIRE" | "LECTURE";
}

export interface Campagne {
  id: string;
  anneeScolaire: string;
  periodeDebut: string;
  periodeFin: string;
  dateCcma: string;
  /** CCMA (second degré) / CCMI (premier degré) — avancement d'échelon, détermine les élus
   * insérés dans les mailings de cette campagne (page Élus CCMA/CCMI) — ou HC/EXC — Hors Classe /
   * Classe exceptionnelle, voir HorsClasseExceptionnellePage. null seulement pour une campagne
   * créée avant l'ajout de ce champ. Conservé pour compatibilité — préférer `commission`/`nature`
   * ci-dessous (plus précis, voir leurs propres commentaires). */
  type: "CCMA" | "CCMI" | "HC" | "EXC" | "MOUVEMENT" | null;
  /** CCMA (second degré) / CCMI (premier degré) — quelle commission gère cette campagne, quelle
   * que soit sa nature (échelon, HC, EXC ou mouvement). null pour une campagne HC/EXC/MOUVEMENT pas
   * encore rattachée à un degré (aucune campagne de ce type n'existe encore à ce jour). */
  commission: "CCMA" | "CCMI" | null;
  /** ECHELON (avancement d'échelon) / HC (hors classe) / EXC (classe exceptionnelle) / MOUVEMENT
   * (mouvement des enseignants) — quel processus cette campagne couvre, indépendamment de la
   * commission. */
  nature: "ECHELON" | "HC" | "EXC" | "MOUVEMENT" | null;
  _count: { teacherSnapshots: number; hcExcSnapshots: number; imports: number };
}

// ---------------------------------------------------------------------------
// Mouvement des enseignants du privé (voir packages/api/prisma/schema.prisma's section du même
// nom, et packages/domain's computeMouvementPlacement pour l'algorithme de placement).
// ---------------------------------------------------------------------------

export type CodePriorite =
  | "A1"
  | "A2"
  | "A3"
  | "A4"
  | "A5"
  | "B1"
  | "B2"
  | "B3"
  | "B4"
  | "C1"
  | "C2"
  | "C3"
  | "D1"
  | "D2"
  | "D3"
  | "E1"
  | "E2"
  | "E3"
  | "E4";

export interface Etablissement {
  codeUai: string;
  nom: string;
  commune: string | null;
  departement: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface Poste {
  id: string;
  campagneId: string;
  etablissement: Etablissement;
  numeroPoste: string;
  disciplineCode: string | null;
  disciplineLibelle: string | null;
  quotiteHeures: number;
  statut: "VACANT" | "SUSCEPTIBLE_VACANT";
  motif: string | null;
  reserveChefEtablissement: boolean;
  profilRequis: string | null;
}

export interface VoeuMouvement {
  id: string;
  candidatureId: string;
  rang: number;
  posteId: string;
  poste: Poste;
}

export interface CandidatureMouvement {
  id: string;
  campagneId: string;
  teacherId: string | null;
  nomUsage: string;
  prenom: string;
  codePriorite: CodePriorite;
  ancienneteJours: number;
  disciplineCode: string | null;
  disciplineLibelle: string | null;
  quotiteReferenceHeures: number;
  grade: string | null;
  estEnseignantPublic: boolean;
  email: string | null;
  voeux: VoeuMouvement[];
}

export interface AvisChefEtablissement {
  id: string;
  posteId: string;
  candidatureId: string;
  classement: number | null;
  avis: "FAVORABLE" | "DEFAVORABLE" | null;
  motifRefus: string | null;
  poste: Poste;
  candidature: { id: string; nomUsage: string; prenom: string; codePriorite: CodePriorite };
}

export type MouvementMailingKind = "codification" | "resultat";

export interface MouvementMailingRecipient {
  candidatureId: string;
  teacherId: string;
  nomUsage: string;
  prenom: string;
  email: string | null;
  codePriorite: CodePriorite;
  ancienneteJours: number;
  postes: { etablissementNom: string; numeroPoste: string; disciplineLibelle: string | null; quotiteHeures: number }[];
  lastStatus: string | null;
}

export interface MouvementMailingSendResult {
  sent: number;
  failed: number;
  results: { candidatureId: string; nomUsage: string; prenom: string; email: string | null; status: "SENT" | "FAILED"; error?: string }[];
  testMode: boolean;
}

export interface AffectationMouvement {
  id: string;
  posteId: string;
  candidatureId: string;
  statut: "PROPOSE_ALGO" | "RETENU_CCMA" | "ACCEPTE" | "REFUSE" | "NOTIFIE";
  rangPriorite: number;
  manuel: boolean;
  horsVoeu: boolean;
  poste: Poste;
  candidature: { id: string; nomUsage: string; prenom: string; codePriorite: CodePriorite; quotiteReferenceHeures: number };
}

export interface ComputedState {
  grilleCode: string;
  echelonSuivant: string;
  indiceActuel: number;
  futurIndice: number;
  gainSalaireBrut: number;
  gainSalaireNet: number;
  dateProchainePromotion: string | null;
}

export interface TeacherListItem {
  teacherId: string;
  nom: string;
  prenom: string;
  /** Position occupée par cette fiche dans le fichier du rectorat d'origine — n'a de sens qu'au
   * sein d'un même grade (chaque grade vient de son propre fichier). Voir le tri "fichier" de
   * DashboardPage.tsx, qui groupe par grade puis trie sur cette valeur. */
  fileOrder: number;
  grade: string;
  /** "06"/"83" pour une campagne CCMI, null pour CCMA (pas de découpage départemental). */
  departement: string | null;
  /** Échelon actuel corrigé pour l'affichage : pour un candidat BA pas encore confirmé, c'est
   * l'échelon de départ réel (6 ou 8), pas l'échelon d'arrivée tel que titré par le rectorat
   * (07/09) — voir baEchelonDepart, qui donne la même valeur explicitement pour la colonne BA. */
  echelonActuel: string;
  dateAccesEchelon: string;
  ancienneteEchelon: number | null;
  avisEvaluation: number | null;
  computedState: ComputedState | null;
  matching:
    | { status: "AUTO_CONFIRMED" | "PENDING_REVIEW" | "CONFIRMED" | "REJECTED"; adherentNom: string; adherentPrenom: string }
    | {
        status: "NON_ADHERENT";
        /** Override manuel (Teacher.isAdherentCorrige) forçant l'affichage "Adhérent" malgré
         * l'absence de rapprochement réel — seul moyen pour une fiche "Saisie manuelle" d'être
         * marquée adhérente ici, puisqu'elle n'a par construction aucun MatchCandidate. */
        isAdherentCorrige?: boolean;
      };
  /** L'échelon de départ (6 ou 8) que la règle BA décrit — la même valeur que dans echelonActuel
   * ci-dessus quand le candidat n'est pas encore confirmé, fournie ici explicitement pour la
   * colonne BA. null = non applicable. */
  baEchelonDepart: 6 | 8 | null;
  /** "promu" / "non_promu" = candidat BA, statut donné directement par le marqueur du rectorat
   * ("Pro BA." = promu, "BA." seul = éligible mais pas promu) — y compris pour les agrégés, dont la
   * BA se décide directement au niveau académique (pas de remontée nationale), et quelle que soit
   * l'ancienneté dans l'échelon (baEligible ci-dessous ne détermine plus ce statut, voir baStatus.ts
   * côté API). null = pas candidat BA ce cycle (pas de marqueur "BA.") — un enseignant suivi sur un
   * autre mécanisme (AN/CL/RE) ce tour-ci, ou hors-classe/classe-exceptionnelle, n'a simplement rien
   * à voir avec la BA. */
  baStatus: "promu" | "non_promu" | null;
  /** Purement informatif (voir baStatus ci-dessus) — null = not applicable (mauvais échelon, ou
   * données d'ancienneté manquantes) — pas "non éligible". */
  baEligible: boolean | null;
  horsClasseEligible: boolean | null;
  classeExceptionnelleEligible: boolean | null;
  /** Correction manuelle "ancienneté à déduire" (interruption de carrière non reflétée par la date
   * d'accès à l'échelon du rectorat) — "AAaMMmJJj", ou null si aucune correction n'est en place. */
  ancienneteADeduire: string | null;
  ancienneteADeduireNote: string | null;
  /** Correction manuelle "ancienneté à reporter" (remplace la dérivation automatique depuis le
   * marqueur RE./CL. du rectorat) — "AAaMMmJJj", ou null si aucune correction n'est en place. */
  ancienneteAReporter: string | null;
  ancienneteAReporterNote: string | null;
  /** Figure brute "report d'ancienneté" telle qu'indiquée par le rectorat (marqueur AN./CL./RE.),
   * à titre informatif uniquement — n'est jamais la valeur utilisée pour le calcul de date quand
   * ancienneteAReporter (la correction manuelle ci-dessus) est vide ; même encodage "AAaMMmJJj" que
   * la correction manuelle (pas de texte lisible), ou null si le rectorat n'en indique aucune. */
  ancienneteAReporterRectorat: string | null;
  /** true pour une fiche créée depuis l'onglet "Saisies manuelles" (enseignant promouvable oublié
   * par le rectorat) plutôt qu'importée d'un fichier rectorat. */
  isManual: boolean;
}

export interface SaisieManuelleInput {
  campagneId: string;
  nom: string;
  prenom: string;
  grade: string;
  echelonActuel: string;
  isAdherent: boolean;
  dateAccesEchelon: string;
  ancienneteADeduire?: string | null;
  ancienneteAReporter?: string | null;
  /** Décision du gestionnaire sur la BA — seul moyen de renseigner un vrai baStatus ("promu"/
   * "non_promu") pour une fiche sans aucune donnée rectorat ; voir routes/saisiesManuelles.ts. Ne
   * doit être envoyé que pour un échelon 6 ou 8. */
  baDecision?: "promu" | "non_promu" | null;
}

export interface SaisieManuelleResult {
  teacherId: string;
  warning: string | null;
  baEligible: boolean | null;
  baEchelonDepart: 6 | 8 | null;
  baStatus: "promu" | "non_promu" | null;
  dateProchainePromotion: string | null;
  gainSalaireNet: number | null;
}

export interface MatchCandidate {
  id: string;
  status: string;
  confidence: number;
  adherent: { id: string; nom: string; prenom: string; grade: string | null; mailPersonnel: string | null };
  teacher: {
    id: string;
    snapshots: {
      nomUsage: string;
      prenom: string;
      grade: string;
      /** La campagne (et donc l'année scolaire) d'où vient cette fiche — un Teacher persiste d'une
       * année sur l'autre, donc sa dernière fiche connue peut dater d'une campagne différente de
       * celle actuellement sélectionnée. null si cette campagne a depuis été supprimée. */
      campagne: { anneeScolaire: string; commission: "CCMA" | "CCMI" | null } | null;
    }[];
  } | null;
  teacherId: string | null;
}

export interface AdherentEligible {
  adherentId: string;
  nom: string;
  prenom: string;
  grade: string | null;
  /** 2 = second degré (CCMA), 1 = premier degré (CCMI), null = grade inconnu. */
  degre: 1 | 2 | null;
  dateProchainePromotion: string | null;
  nonPresentDansRectorat: boolean;
}

/** One grade's worth of results from a rectorat import — a file usually holds just one grade, but a
 * combined "CN-HC-CE" export detects and imports several, each reported separately here. */
export interface RectoratGradeImportResult {
  gradeCode: string;
  grade: string;
  imported: number;
  warnings: { nomUsage: string; prenom: string; warnings: string[] }[];
  /** Set instead of `imported`/`warnings` being meaningful when this block's grade code isn't recognized. */
  error?: string;
}

export interface RectoratImportResult {
  results: RectoratGradeImportResult[];
}

export interface AdherentImportResult {
  created: number;
  updated: number;
  /** Adherents deleted because they no longer appeared in this import (they left the union). */
  deleted: number;
  unmappedFields: string[];
  matching: { autoConfirmed: number; pendingReview: number };
}

export interface HcExcImportResult {
  processus: string | null;
  grade: string;
  vivier: string | null;
  imported: number;
  warnings: { nomUsage: string; prenom: string; warnings: string[] }[];
  bareme: { calcules: number; nonCalcules: number } | null;
}

export interface HcExcTeacherRow {
  id: string;
  teacherId: string;
  nomUsage: string;
  prenom: string;
  grade: string;
  vivier: string | null;
  rang: number;
  totalBareme: number | null;
  choixRecteur: boolean;
  /** Override manuel (onglet Mailing) — null = suit choixRecteur. */
  decisionManuelle: boolean | null;
  /** Décision effective (decisionManuelle si renseignée, sinon choixRecteur). */
  promu: boolean;
  appreciationRecteur: string | null;
  pointsRecteur: number | null;
  pointsAnciennete: number | null;
  isAdherent: boolean;
  adherentEmail: string | null;
}

export interface HcExcGroupe {
  grade: string;
  vivier: string | null;
  nombrePromus: number;
  rangDernierPromu: number | null;
  totalBaremeDernierPromu: number | null;
}

export interface HcExcListResult {
  rows: HcExcTeacherRow[];
  groupes: HcExcGroupe[];
}

export interface AcademicEmailImportResult {
  imported: number;
}

export type AdelSyncType = "CCMA" | "CCMI";

export interface AdelSyncLogEntry {
  id: string;
  type: AdelSyncType;
  status: "SUCCESS" | "FAILED";
  syncedAt: string;
  created: number;
  updated: number;
  error: string | null;
}

export interface AdelSyncResult {
  syncedAt: string;
  created: number;
  updated: number;
  /** Adherents deleted because they no longer appeared in this sync (they left the union). */
  deleted: number;
  unmappedFields: string[];
  matching: { autoConfirmed: number; pendingReview: number };
}

export interface AdelSettings {
  loginUrl: string | null;
  username: string | null;
  spelcName: string;
  /** Never the password itself — only whether one is currently configured. */
  hasPassword: boolean;
  updatedAt: string | null;
}

export interface MailingRecipient {
  teacherId: string;
  adherentId: string | null;
  /** false = non-adhérent, notified at their academic address (looked up by nom/prénom) instead
   * of a personal one, since none is known for them. */
  isAdherent: boolean;
  nom: string;
  prenom: string;
  civilite: string | null;
  /** true when `civilite` was guessed from the prénom (non-adhérent, no declared value) — display
   * it as an estimation, never as a fact. */
  civiliteEstimee: boolean;
  grade: string;
  /** "06"/"83" pour une campagne CCMI, null pour CCMA (pas de découpage départemental). */
  departement: string | null;
  echelonDepart: string;
  echelonSuivant: string;
  indiceActuel: number;
  futurIndice: number;
  gainSalaireBrut: number;
  gainSalaireNet: number;
  dateProchainePromotion: string | null;
  email: string | null;
  lastStatus: "SENT" | "FAILED" | null;
  lastSentAt: string | null;
  lastError: string | null;
  /** Même règle que la colonne "Éligibilité BA" de DashboardPage — voir baCell() dans MailingPage.tsx. */
  baStatus: "promu" | "non_promu" | null;
  baEchelonDepart: 6 | 8 | null;
  /** S'est désabonné des notifications (lien en pied de mail, non-adhérent uniquement) — /send
   * l'exclut toujours de l'envoi, même sélectionné explicitement ; voir MailingPage.tsx. */
  optedOut: boolean;
}

export interface MailingPreview {
  to: string | null;
  subject: string;
  html: string;
}

/** "generique" = le mailing standard. "ccma_avancement" = le modèle reconstruit à partir du
 * courrier CCMA original (report d'ancienneté, bonification, comparaison au dernier promu...),
 * aussi utilisé pour la CCMI (mêmes règles, sans la phrase sur le nombre de sièges) — n'existe que
 * pour une campagne de type CCMA ou CCMI. */
export type MailingTemplate = "generique" | "ccma_avancement";

export interface MailingSendResult {
  sent: number;
  failed: number;
  results: { teacherId: string; nom: string; prenom: string; email: string | null; status: "SENT" | "FAILED"; error?: string }[];
  /** true when this send was redirected to the test address (Paramètres) rather than real recipients. */
  testMode: boolean;
  /** Nombre de destinataires désabonnés exclus de cet envoi (toujours, même sélectionnés explicitement). */
  skippedOptedOut: number;
}

export type HcExcMailingKind = "resultat" | "reclassement";

/** Un destinataire du mailing Hors Classe/Classe exceptionnelle — champs communs aux deux types
 * d'envoi (résultat de la CCMA/CCMI, reclassement) ; les champs propres au reclassement
 * (nouvelEchelon, gainSalaireNet...) ne sont présents que pour kind="reclassement". */
export interface HcExcMailingRecipient {
  teacherId: string;
  adherentId: string | null;
  isAdherent: boolean;
  nom: string;
  prenom: string;
  grade: string;
  rang: number;
  vivier: string | null;
  hcExcSnapshotId: string;
  choixRecteur: boolean;
  /** Override manuel (modifiable depuis cette page) — null = suit choixRecteur. */
  decisionManuelle: boolean | null;
  /** Décision effective (decisionManuelle si renseignée, sinon choixRecteur). */
  promu: boolean;
  totalBareme: number | null;
  email: string | null;
  lastStatus: "SENT" | "FAILED" | null;
  optedOut: boolean;
  // Présents seulement pour kind="reclassement" :
  nouveauGrade?: string;
  nouvelEchelon?: string;
  ancienneteReporteeJours?: number;
  gainSalaireNet?: number;
  dateProchainePromotion?: string | null;
}

export interface BrevoSettings {
  senderEmail: string | null;
  senderName: string;
  /** Never the API key itself — only whether one is currently configured. */
  hasApiKey: boolean;
  testMode: boolean;
  testEmail: string | null;
  testMaxSends: number | null;
  updatedAt: string | null;
}

export interface MistralSettings {
  model: string;
  /** Never the API key itself — only whether one is currently configured. */
  hasApiKey: boolean;
  updatedAt: string | null;
}

export interface MatchingSettings {
  /** 0 to 1 — see @spelc/import's matchAdherents (DEFAULT_MIN_SUGGESTION_THRESHOLD). */
  minSuggestionThreshold: number;
  updatedAt: string | null;
}

export interface AiAssistantAnswer {
  sql: string;
  rowCount: number;
  rows: Record<string, unknown>[];
  summary: string;
}

export interface Elu {
  id: string;
  commission: "CCMA" | "CCMI";
  role: "TITULAIRE" | "SUPPLEANT";
  prenom: string;
  nom: string;
  telephone: string | null;
  email: string | null;
}

export interface EluInput {
  commission: "CCMA" | "CCMI";
  role: "TITULAIRE" | "SUPPLEANT";
  prenom: string;
  nom: string;
  telephone?: string;
  email?: string;
}

export interface MailingBranding {
  t1Text: string | null;
  logoDataUrl: string | null;
}

export interface SocialLink {
  id: string;
  label: string;
  url: string;
  ordre: number;
}

interface GenreBreakdown {
  hommes: { n: number; pct: number };
  femmes: { n: number; pct: number };
  indetermine: { n: number; pct: number };
}

/** Un candidat BA (échelon 6 ou 8) que le fichier rectorat seul laisse "non promu" — `selected`
 * porte le véritable état de reliquat (voir schema.prisma's ReliquatPromotion) ; la liste elle-même
 * reste stable une fois une personne sélectionnée (voir reliquats.ts côté API) plutôt que de la
 * faire disparaître au moment où elle devient "promu". */
export interface ReliquatCandidate {
  teacherId: string;
  nom: string;
  prenom: string;
  bareme: number | null;
  ancienneteGrade: number | null;
  ancienneteEchelon: number | null;
  dateEligibiliteBA: string | null;
  selected: boolean;
}

export interface ReliquatGroup {
  grade: string;
  echelon: 6 | 8;
  /** "06" / "83" pour une campagne CCMI, null pour CCMA (pas de découpage départemental). */
  departement: string | null;
  candidates: ReliquatCandidate[];
}

export interface ReliquatCandidates {
  campagneId: string;
  groups: ReliquatGroup[];
}

export interface CampagneStats {
  /** Tous les grades présents dans la campagne — indépendant du filtre `grade` éventuellement
   * appliqué à cette même réponse, pour que le menu qui le pilote ne se réduise pas à une option
   * une fois un grade sélectionné. */
  grades: string[];
  ba: {
    promus: number;
    nonPromus: number;
    /** promus + nonPromus. */
    promouvables: number;
    pctPromus: number;
    genre: GenreBreakdown;
  };
  tousLesPromus: {
    total: number;
    genre: GenreBreakdown;
  };
}

export interface MailingLogEvent {
  type: string;
  url: string | null;
  occurredAt: string;
}

export interface MailingLogEntry {
  id: string;
  email: string;
  status: "SENT" | "FAILED";
  error: string | null;
  sentAt: string;
  nom: string | null;
  prenom: string | null;
  events: MailingLogEvent[];
}

export type ReclassementCas = "CAS1" | "CAS2" | "CAS3";

export interface ReclassementSauvegarde {
  id: string;
  cas: ReclassementCas;
  nom: string;
  prenom: string;
  parametres: unknown;
  resultat: unknown;
  savedAt: string;
}

export interface EchelonRowApi {
  id: string;
  grilleCode: string;
  echelon: string;
  echelonSuivant: string;
  indice: number;
  dureeAnnees: number | null;
  dureeAlternative: number | null;
}

export interface GrilleApi {
  code: string;
  label: string;
  rows: EchelonRowApi[];
}

export interface GradeMappingApi {
  grade: string;
  grilleCode: string;
  degre: number;
  accesHorsClasse: boolean;
  accesClasseExceptionnelle: boolean;
}

export interface ValeurDuPointApi {
  id: string;
  valeur: number;
  applicableA: string;
}

export interface GrillesData {
  grilles: GrilleApi[];
  gradeMappings: GradeMappingApi[];
  valeurDuPoint: ValeurDuPointApi | null;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: CurrentUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<CurrentUser>("/auth/me"),
  campagnes: () => request<Campagne[]>("/campagnes"),
  createCampagne: (data: {
    anneeScolaire: string;
    periodeDebut: string;
    periodeFin: string;
    dateCcma: string;
    type: "CCMA" | "CCMI" | "HC" | "EXC";
    /** Seulement utile (et optionnel) quand `type` est HC/EXC — voir deriveCommissionNature côté
     * API. Ignoré pour CCMA/CCMI, dont la commission est le type lui-même. */
    commission?: "CCMA" | "CCMI";
  }) => request<Campagne>("/campagnes", { method: "POST", body: JSON.stringify(data) }),
  /** Crée les 8 campagnes d'une année scolaire en un appel (CCMA/CCMI échelon + CCMA/CCMI HC +
   * CCMA/CCMI EXC + CCMA/CCMI Mouvement) — idempotent : une case déjà couverte pour cette année
   * scolaire est renvoyée dans `skipped`, jamais dupliquée (voir routes/campagnes.ts's own doc
   * comment). Pas de dateCcma ici : chaque commission a sa propre date de réunion, à renseigner
   * individuellement une fois connue (page Import / Hors classe-Classe exceptionnelle). */
  createAnneeScolaire: (data: { anneeScolaire: string; periodeDebut: string; periodeFin: string }) =>
    request<{ created: Campagne[]; skipped: { commission: "CCMA" | "CCMI"; nature: "ECHELON" | "HC" | "EXC" | "MOUVEMENT" }[] }>(
      "/campagnes/annee-scolaire",
      { method: "POST", body: JSON.stringify(data) },
    ),
  /** Irreversible : supprime les 8 campagnes (au plus) de cette année scolaire et toutes leurs
   * données (enseignants importés, promotions calculées, reliquats, contingents, historique de
   * mailing) — voir routes/campagnes.ts's own doc comment. Le caller (Layout.tsx) est responsable
   * d'avoir déjà prévenu l'admin avant d'appeler ceci. */
  deleteAnneeScolaire: (anneeScolaire: string) =>
    request<void>(`/campagnes/annee-scolaire/${encodeURIComponent(anneeScolaire)}`, { method: "DELETE" }),
  updateCampagneType: (id: string, type: "CCMA" | "CCMI" | "HC" | "EXC") =>
    request<Campagne>(`/campagnes/${id}`, { method: "PATCH", body: JSON.stringify({ type }) }),
  updateCampagne: (
    id: string,
    data: Partial<{ anneeScolaire: string; periodeDebut: string; periodeFin: string; dateCcma: string }>,
  ) => request<Campagne>(`/campagnes/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  /** Irreversible: deletes the campagne and every piece of data tied to it (imports, snapshots,
   * computed states, mailing logs...) — see routes/campagnes.ts's own doc comment. The caller must
   * warn the admin before calling this; nothing here asks for confirmation again. */
  deleteCampagne: (id: string) => request<void>(`/campagnes/${id}`, { method: "DELETE" }),
  teachers: (campagneId: string) => request<TeacherListItem[]>(`/teachers?campagneId=${campagneId}`),
  creerSaisieManuelle: (input: SaisieManuelleInput) =>
    request<SaisieManuelleResult>("/saisies-manuelles", { method: "POST", body: JSON.stringify(input) }),
  saisiesManuelles: (campagneId: string) => request<TeacherListItem[]>(`/saisies-manuelles?campagneId=${campagneId}`),
  updateAncienneteADeduire: (teacherId: string, ancienneteADeduire: string | null, ancienneteADeduireNote: string | null) =>
    request<{ ancienneteADeduire: string | null; ancienneteADeduireNote: string | null; warnings: string[] }>(
      `/teachers/${teacherId}/anciennete-a-deduire`,
      { method: "PUT", body: JSON.stringify({ ancienneteADeduire, ancienneteADeduireNote }) },
    ),
  updateAncienneteAReporter: (teacherId: string, ancienneteAReporter: string | null, ancienneteAReporterNote: string | null) =>
    request<{ ancienneteAReporter: string | null; ancienneteAReporterNote: string | null; warnings: string[] }>(
      `/teachers/${teacherId}/anciennete-a-reporter`,
      { method: "PUT", body: JSON.stringify({ ancienneteAReporter, ancienneteAReporterNote }) },
    ),
  stats: (campagneId: string, grade?: string) =>
    request<CampagneStats>(`/stats?campagneId=${campagneId}${grade ? `&grade=${encodeURIComponent(grade)}` : ""}`),
  pendingMatches: (campagneId?: string) =>
    request<MatchCandidate[]>(`/matches?status=PENDING_REVIEW${campagneId ? `&campagneId=${campagneId}` : ""}`),
  matchStats: () =>
    request<{ totalAdherents: number; totalTeachers: number; adherentsWithNoGradeInPool: number; adherentsWithUnknownGrade: number }>(
      "/matches/stats",
    ),
  adherentsEligibles: (campagneId: string) => request<AdherentEligible[]>(`/adherents/eligibles?campagneId=${campagneId}`),
  /** Export Excel des adhérents éligibles mais absents de tout fichier rectorat de cette campagne
   * (voir routes/adherents.ts's own doc comment pour ce que ça couvre exactement). */
  adherentsEligiblesNonPresentsXlsx: (campagneId: string) => requestBlob(`/adherents/eligibles-non-presents.xlsx?campagneId=${campagneId}`),
  /** Export Excel des enseignants promouvables de la campagne, avec les mêmes colonnes que le tableau du Dashboard. */
  teachersExportXlsx: (campagneId: string) => requestBlob(`/teachers/export.xlsx?campagneId=${campagneId}`),
  confirmMatch: (id: string, teacherId?: string) =>
    request(`/matches/${id}/confirm`, { method: "POST", body: JSON.stringify({ teacherId }) }),
  rejectMatch: (id: string) => request(`/matches/${id}/reject`, { method: "POST" }),
  rescanMatches: (campagneId: string) =>
    request<{ autoConfirmed: number; pendingReview: number; clearedLowConfidence: number }>(`/matches/rescan`, {
      method: "POST",
      body: JSON.stringify({ campagneId }),
    }),
  importRectorat: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<RectoratImportResult>("/imports/rectorat", form);
  },
  importHcExc: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<HcExcImportResult>("/imports/hc-exc", form);
  },
  hcExcTeachers: (campagneId: string) => request<HcExcListResult>(`/hc-exc?campagneId=${campagneId}`),
  /** null revient au marqueur "Choix du Recteur" du fichier rectorat. */
  updateHcExcDecision: (hcExcSnapshotId: string, decisionManuelle: boolean | null) =>
    request<{ id: string; choixRecteur: boolean; decisionManuelle: boolean | null; promu: boolean }>(`/hc-exc/${hcExcSnapshotId}/decision`, {
      method: "PATCH",
      body: JSON.stringify({ decisionManuelle }),
    }),
  importAdherents: (file: File, campagneId: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("campagneId", campagneId);
    return upload<AdherentImportResult>("/imports/adherents", form);
  },
  importAcademicEmails: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return upload<AcademicEmailImportResult>("/imports/academic-emails", form);
  },
  adelLastSync: (type: AdelSyncType) => request<AdelSyncLogEntry | null>(`/adel/last?type=${type}`),
  adelSync: (type: AdelSyncType, campagneId: string) =>
    request<AdelSyncResult>("/adel/sync", { method: "POST", body: JSON.stringify({ type, campagneId }) }),
  mailingEligible: (campagneId: string) => request<MailingRecipient[]>(`/mailing/eligible?campagneId=${campagneId}`),
  mailingPreview: (campagneId: string, teacherId: string, template?: MailingTemplate) =>
    request<MailingPreview>(
      `/mailing/preview?campagneId=${campagneId}&teacherId=${teacherId}${template ? `&template=${template}` : ""}`,
    ),
  mailingLog: (campagneId: string) => request<MailingLogEntry[]>(`/mailing/log?campagneId=${campagneId}`),
  mailingSend: (campagneId: string, teacherIds?: string[], template?: MailingTemplate) =>
    request<MailingSendResult>("/mailing/send", { method: "POST", body: JSON.stringify({ campagneId, teacherIds, template }) }),
  /** One PDF, one page per selected recipient's letter — the same content /send would e-mail them. */
  mailingPdf: (campagneId: string, teacherIds: string[], template?: MailingTemplate) =>
    requestBlob("/mailing/pdf", { method: "POST", body: JSON.stringify({ campagneId, teacherIds, template }) }),
  /** Same letters as mailingPdf, as one plain-text file — faster (no PDF render) and directly
   * diffable/greppable. */
  mailingText: (campagneId: string, teacherIds: string[], template?: MailingTemplate) =>
    requestBlob("/mailing/text", { method: "POST", body: JSON.stringify({ campagneId, teacherIds, template }) }),
  updateMailingEmail: (teacherId: string, email: string) =>
    request<{ email: string }>(`/mailing/${teacherId}/email`, { method: "PUT", body: JSON.stringify({ email }) }),
  /** null clears the override, reverting to the declared/estimated civilité. */
  updateMailingCivilite: (teacherId: string, civilite: "M" | "Mme" | null) =>
    request<{ civilite: "M" | "Mme" | null }>(`/mailing/${teacherId}/civilite`, { method: "PUT", body: JSON.stringify({ civilite }) }),
  /** Affichage seulement (formule de politesse + lien de désabonnement) — ne change jamais
   * l'adresse d'envoi. null clears the override, reverting to the real adhérent↔enseignant link. */
  updateMailingIsAdherent: (teacherId: string, isAdherent: boolean | null) =>
    request<{ isAdherent: boolean | null }>(`/mailing/${teacherId}/is-adherent`, { method: "PUT", body: JSON.stringify({ isAdherent }) }),
  hcExcMailingEligible: (campagneId: string, kind: HcExcMailingKind) =>
    request<HcExcMailingRecipient[]>(`/hc-exc-mailing/eligible?campagneId=${campagneId}&kind=${kind}`),
  hcExcMailingPreview: (campagneId: string, teacherId: string, kind: HcExcMailingKind) =>
    request<MailingPreview>(`/hc-exc-mailing/preview?campagneId=${campagneId}&teacherId=${teacherId}&kind=${kind}`),
  hcExcMailingLog: (campagneId: string, kind: HcExcMailingKind) =>
    request<MailingLogEntry[]>(`/hc-exc-mailing/log?campagneId=${campagneId}&kind=${kind}`),
  hcExcMailingSend: (campagneId: string, kind: HcExcMailingKind, teacherIds?: string[]) =>
    request<MailingSendResult>("/hc-exc-mailing/send", { method: "POST", body: JSON.stringify({ campagneId, kind, teacherIds }) }),
  /** Un PDF, une page par destinataire sélectionné — même contenu que hcExcMailingSend enverrait. */
  hcExcMailingPdf: (campagneId: string, kind: HcExcMailingKind, teacherIds: string[]) =>
    requestBlob("/hc-exc-mailing/pdf", { method: "POST", body: JSON.stringify({ campagneId, kind, teacherIds }) }),
  /** Mêmes lettres que hcExcMailingPdf, en texte brut. */
  hcExcMailingText: (campagneId: string, kind: HcExcMailingKind, teacherIds: string[]) =>
    requestBlob("/hc-exc-mailing/text", { method: "POST", body: JSON.stringify({ campagneId, kind, teacherIds }) }),
  grilles: () => request<GrillesData>("/grilles"),
  updateEchelonIndice: (grilleCode: string, echelon: string, indice: number) =>
    request<EchelonRowApi>(`/grilles/${encodeURIComponent(grilleCode)}/rows/${encodeURIComponent(echelon)}`, {
      method: "PATCH",
      body: JSON.stringify({ indice }),
    }),
  createValeurDuPoint: (valeur: number, applicableA: string) =>
    request<ValeurDuPointApi>("/grilles/valeur-du-point", { method: "POST", body: JSON.stringify({ valeur, applicableA }) }),
  reliquatCandidates: (campagneId: string) => request<ReliquatCandidates>(`/reliquats/${campagneId}`),
  selectReliquat: (campagneId: string, teacherId: string) =>
    request<{ ok: true }>("/reliquats", { method: "POST", body: JSON.stringify({ campagneId, teacherId }) }),
  unselectReliquat: (campagneId: string, teacherId: string) =>
    request<{ ok: true }>(`/reliquats/${campagneId}/${teacherId}`, { method: "DELETE" }),
  adelSettings: () => request<AdelSettings>("/settings/adel"),
  updateAdelSettings: (data: { loginUrl: string; username: string; password?: string; spelcName: string }) =>
    request<AdelSettings>("/settings/adel", { method: "PUT", body: JSON.stringify(data) }),
  brevoSettings: () => request<BrevoSettings>("/settings/brevo"),
  updateBrevoSettings: (data: {
    senderEmail: string;
    senderName: string;
    apiKey?: string;
    testMode: boolean;
    testEmail?: string;
    testMaxSends?: number;
  }) => request<BrevoSettings>("/settings/brevo", { method: "PUT", body: JSON.stringify(data) }),
  elus: (commission?: "CCMA" | "CCMI") => request<Elu[]>(`/elus${commission ? `?commission=${commission}` : ""}`),
  createElu: (data: EluInput) => request<Elu>("/elus", { method: "POST", body: JSON.stringify(data) }),
  updateElu: (id: string, data: Partial<EluInput>) => request<Elu>(`/elus/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteElu: (id: string) => request<void>(`/elus/${id}`, { method: "DELETE" }),
  /** Échange la position avec le voisin immédiat au sein du même groupe (commission, role) —
   * flèches haut/bas de la page Élus. */
  moveElu: (id: string, direction: "up" | "down") => request<{ ok: boolean }>(`/elus/${id}/move`, { method: "POST", body: JSON.stringify({ direction }) }),
  mailingBranding: () => request<MailingBranding>("/settings/mailing-branding"),
  updateMailingBrandingText: (t1Text: string) =>
    request<MailingBranding>("/settings/mailing-branding", { method: "PUT", body: JSON.stringify({ t1Text }) }),
  uploadMailingLogo: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return upload<MailingBranding>("/settings/mailing-branding/logo", form);
  },
  deleteMailingLogo: () => request<MailingBranding>("/settings/mailing-branding/logo", { method: "DELETE" }),
  socialLinks: () => request<SocialLink[]>("/settings/social-links"),
  updateSocialLinks: (links: { label: string; url: string }[]) =>
    request<SocialLink[]>("/settings/social-links", { method: "PUT", body: JSON.stringify({ links }) }),
  mistralSettings: () => request<MistralSettings>("/settings/mistral"),
  updateMistralSettings: (data: { model: string; apiKey?: string }) =>
    request<MistralSettings>("/settings/mistral", { method: "PUT", body: JSON.stringify(data) }),
  matchingSettings: () => request<MatchingSettings>("/settings/matching"),
  updateMatchingSettings: (minSuggestionThreshold: number) =>
    request<MatchingSettings>("/settings/matching", { method: "PUT", body: JSON.stringify({ minSuggestionThreshold }) }),
  aiAssistantSuggestions: () => request<{ questions: string[] }>("/ai-assistant/suggestions"),
  askAiAssistant: (question: string, campagneId?: string) =>
    request<AiAssistantAnswer>("/ai-assistant/ask", { method: "POST", body: JSON.stringify({ question, campagneId }) }),
  saveReclassement: (cas: ReclassementCas, nom: string, prenom: string, parametres: unknown, resultat: unknown) =>
    request<ReclassementSauvegarde>("/reclassements", { method: "POST", body: JSON.stringify({ cas, nom, prenom, parametres, resultat }) }),
  /** Au plus un résultat par (cas, nom, prénom) — voir ReclassementSauvegarde (schema.prisma). */
  findReclassement: (cas: ReclassementCas, nom: string, prenom: string) =>
    request<ReclassementSauvegarde | null>(`/reclassements?cas=${cas}&nom=${encodeURIComponent(nom)}&prenom=${encodeURIComponent(prenom)}`),

  // --- Mouvement des enseignants du privé ---
  mouvementPostes: (campagneId: string) => request<Poste[]>(`/mouvement/postes?campagneId=${campagneId}`),
  importMouvementPostes: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<{ imported: number; warnings: { rowNumber: number; reason: string }[] }>("/mouvement/postes/import", form);
  },
  /** Import du fichier officiel du mouvement (académie de Nice, onglet "Fichier pour CCMA") —
   * postes, candidatures et vœux en une seule fois. */
  importMouvementFichierCcma: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<{ postesImportes: number; candidatsImportes: number; warnings: { rowNumber: number; reason: string }[] }>("/mouvement/import-ccma", form);
  },
  createMouvementPoste: (
    campagneId: string,
    data: {
      etablissementCodeUai: string;
      etablissementNom: string;
      numeroPoste: string;
      disciplineCode?: string | null;
      disciplineLibelle?: string | null;
      quotiteHeures: number;
      statut: "VACANT" | "SUSCEPTIBLE_VACANT";
      motif?: string | null;
      reserveChefEtablissement?: boolean;
      profilRequis?: string | null;
    },
  ) => request<Poste>("/mouvement/postes", { method: "POST", body: JSON.stringify({ campagneId, ...data }) }),
  updateMouvementPoste: (id: string, data: Partial<Omit<Poste, "id" | "campagneId" | "etablissement">>) =>
    request<Poste>(`/mouvement/postes/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteMouvementPoste: (id: string) => request<void>(`/mouvement/postes/${id}`, { method: "DELETE" }),

  mouvementEtablissements: (campagneId: string) => request<Etablissement[]>(`/mouvement/etablissements?campagneId=${campagneId}`),
  updateMouvementEtablissement: (codeUai: string, data: Partial<{ latitude: number | null; longitude: number | null }>) =>
    request<Etablissement>(`/mouvement/etablissements/${codeUai}`, { method: "PATCH", body: JSON.stringify(data) }),

  mouvementCandidatures: (campagneId: string) => request<CandidatureMouvement[]>(`/mouvement/candidatures?campagneId=${campagneId}`),
  importMouvementCandidatures: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<{ imported: number; warnings: { rowNumber: number; reason: string }[] }>("/mouvement/candidatures/import", form);
  },
  importMouvementVoeux: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<{ imported: number; warnings: { rowNumber: number; reason: string }[] }>("/mouvement/candidatures/voeux-import", form);
  },
  createMouvementCandidature: (
    campagneId: string,
    data: {
      nomUsage: string;
      prenom: string;
      codePriorite: CodePriorite;
      ancienneteJours: number;
      disciplineCode?: string | null;
      disciplineLibelle?: string | null;
      quotiteReferenceHeures: number;
      estEnseignantPublic?: boolean;
      email?: string | null;
    },
  ) => request<CandidatureMouvement>("/mouvement/candidatures", { method: "POST", body: JSON.stringify({ campagneId, ...data }) }),
  updateMouvementCandidature: (
    id: string,
    data: Partial<{
      nomUsage: string;
      prenom: string;
      codePriorite: CodePriorite;
      ancienneteJours: number;
      disciplineCode: string | null;
      disciplineLibelle: string | null;
      quotiteReferenceHeures: number;
      estEnseignantPublic: boolean;
      email: string | null;
    }>,
  ) => request<CandidatureMouvement>(`/mouvement/candidatures/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteMouvementCandidature: (id: string) => request<void>(`/mouvement/candidatures/${id}`, { method: "DELETE" }),
  /** Remplace entièrement la liste ordonnée des vœux (1 à 20) — le rang est la position dans le tableau. */
  setMouvementVoeux: (candidatureId: string, posteIds: string[]) =>
    request<VoeuMouvement[]>(`/mouvement/candidatures/${candidatureId}/voeux`, { method: "PUT", body: JSON.stringify({ posteIds }) }),

  mouvementAvis: (campagneId: string) => request<AvisChefEtablissement[]>(`/mouvement/avis?campagneId=${campagneId}`),
  setMouvementAvis: (data: { posteId: string; candidatureId: string; classement?: number | null; avis?: "FAVORABLE" | "DEFAVORABLE" | null; motifRefus?: string | null }) =>
    request<AvisChefEtablissement>("/mouvement/avis", { method: "PUT", body: JSON.stringify(data) }),
  importMouvementAvis: (campagneId: string, file: File) => {
    const form = new FormData();
    form.append("campagneId", campagneId);
    form.append("file", file);
    return upload<{ imported: number; warnings: { rowNumber: number; reason: string }[] }>("/mouvement/avis/import", form);
  },

  computeMouvementPlacement: (campagneId: string) =>
    request<{ placed: number; postesNonPourvus: number }>(`/mouvement/placement/compute?campagneId=${campagneId}`, { method: "POST" }),
  mouvementPlacement: (campagneId: string) => request<AffectationMouvement[]>(`/mouvement/placement?campagneId=${campagneId}`),
  updateMouvementAffectation: (id: string, data: Partial<{ statut: AffectationMouvement["statut"]; candidatureId: string }>) =>
    request<AffectationMouvement>(`/mouvement/placement/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  // --- Mailing Mouvement des enseignants ---
  mouvementMailingEligible: (campagneId: string, kind: MouvementMailingKind) =>
    request<MouvementMailingRecipient[]>(`/mouvement-mailing/eligible?campagneId=${campagneId}&kind=${kind}`),
  mouvementMailingPreview: (campagneId: string, candidatureId: string, kind: MouvementMailingKind) =>
    request<MailingPreview>(`/mouvement-mailing/preview?campagneId=${campagneId}&candidatureId=${candidatureId}&kind=${kind}`),
  mouvementMailingLog: (campagneId: string, kind: MouvementMailingKind) =>
    request<MailingLogEntry[]>(`/mouvement-mailing/log?campagneId=${campagneId}&kind=${kind}`),
  mouvementMailingSend: (campagneId: string, kind: MouvementMailingKind, candidatureIds?: string[]) =>
    request<MouvementMailingSendResult>("/mouvement-mailing/send", { method: "POST", body: JSON.stringify({ campagneId, kind, candidatureIds }) }),
  mouvementMailingPdf: (campagneId: string, kind: MouvementMailingKind, candidatureIds: string[]) =>
    requestBlob("/mouvement-mailing/pdf", { method: "POST", body: JSON.stringify({ campagneId, kind, candidatureIds }) }),
  mouvementMailingText: (campagneId: string, kind: MouvementMailingKind, candidatureIds: string[]) =>
    requestBlob("/mouvement-mailing/text", { method: "POST", body: JSON.stringify({ campagneId, kind, candidatureIds }) }),
};
