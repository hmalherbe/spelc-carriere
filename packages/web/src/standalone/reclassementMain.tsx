import React from "react";
import ReactDOM from "react-dom/client";
import { ReclassementSimulateur } from "../pages/ReclassementSimulateur.js";
import "../styles.css";

/**
 * Point d'entrée du build autonome "reclassement.html" (voir
 * vite.standalone-reclassement.config.ts) — un seul fichier HTML, sans serveur ni compte,
 * distribuable à un délégué ou un collègue qui n'a pas accès à l'application. Réutilise le même
 * composant ReclassementSimulateur (donc les mêmes calculs testés de @spelc/domain) que
 * l'application complète — jamais une logique de calcul dupliquée à la main, qui avait causé de
 * vrais écarts dans l'ancien outil HTML autonome (voir le commentaire en tête de
 * ReclassementSimulateur.tsx).
 */
function StandaloneApp() {
  return (
    <div className="import-page">
      <section className="card">
        <h1>Spelc Côte d'Azur — Simulateur de reclassement</h1>
        <p className="hint">
          Outil autonome : tous les calculs se font dans votre navigateur, rien n'est envoyé ni enregistré sur aucun
          serveur. La fonctionnalité d'enregistrement/rechargement par nom/prénom (disponible dans l'application
          complète) n'est pas disponible ici.
        </p>
      </section>
      <ReclassementSimulateur />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StandaloneApp />
  </React.StrictMode>,
);
