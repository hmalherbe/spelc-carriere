import type { ReclassementCas, ReclassementSauvegarde } from "../api.js";

/**
 * Remplace ../api.js (le vrai client HTTP) dans le build autonome "reclassement.html" — voir
 * vite.standalone-reclassement.config.ts, qui alias ../api.js vers ce fichier pour CE build
 * uniquement (l'application normale continue d'utiliser le vrai client). ReclassementSimulateur.tsx
 * n'utilise `api` que pour enregistrer/recharger un reclassement par nom/prénom, une fonctionnalité
 * qui suppose un serveur — absent dans ce fichier HTML autonome distribué sans compte ni connexion.
 * Rejette proprement avec un message clair plutôt que de laisser échouer un fetch() vers un serveur
 * inexistant (message réseau confus type "Failed to fetch").
 */
const INDISPONIBLE = "Fonctionnalité non disponible dans cette version autonome (hors connexion, sans compte) — le calcul lui-même fonctionne normalement.";

export const api = {
  saveReclassement: (_cas: ReclassementCas, _nom: string, _prenom: string, _parametres: unknown, _resultat: unknown): Promise<ReclassementSauvegarde> =>
    Promise.reject(new Error(INDISPONIBLE)),
  findReclassement: (_cas: ReclassementCas, _nom: string, _prenom: string): Promise<ReclassementSauvegarde | null> =>
    Promise.reject(new Error(INDISPONIBLE)),
};
