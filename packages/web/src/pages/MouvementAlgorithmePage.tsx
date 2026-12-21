/** Explique les critères du calcul de placement proposé (computeMouvementPlacement,
 * @spelc/domain), dans l'ordre où ils s'appliquent — page purement informative, aucun appel API. */
export function MouvementAlgorithmePage() {
  return (
    <div className="import-page">
      <section className="card">
        <h2>Algorithme du placement</h2>
        <p className="hint">
          Le "Placement proposé" est une simulation/aide à la décision, jamais la décision finale : la CCMA/CCMI et les chefs
          d'établissement gardent la main, et chaque ligne reste corrigeable à la main sans être écrasée par un recalcul.
        </p>
        <p>
          Pour chaque candidat non encore placé, l'algorithme examine ses vœux dans l'ordre déclaré et tente de l'affecter au
          premier poste encore accessible. Quand plusieurs candidats se disputent le même poste, les critères ci-dessous
          s'appliquent, <strong>dans cet ordre</strong> — un critère plus haut dans la liste l'emporte toujours sur les suivants.
        </p>
      </section>

      <section className="card">
        <h2>Critères d'exclusion (un poste incompatible n'est jamais proposé)</h2>
        <ol>
          <li>
            <strong>Discipline</strong> — un poste n'est jamais proposé à un candidat d'une discipline différente de la sienne,
            sauf si le poste ou le candidat n'a pas de discipline renseignée (aucune vérification possible dans ce cas).
          </li>
          <li>
            <strong>Poste réservé</strong> — un poste marqué "réservé pour la nomination d'un chef d'établissement" n'est jamais
            proposé à un candidat ordinaire.
          </li>
          <li>
            <strong>Avis défavorable</strong> — un avis Défavorable du chef d'établissement sur ce (poste, candidat) précis
            exclut ce poste pour ce candidat ; il se reporte sur son vœu suivant.
          </li>
        </ol>
      </section>

      <section className="card">
        <h2>Critères de départage (entre candidats restant en lice pour un même poste)</h2>
        <ol>
          <li>
            <strong>Vœux du candidat</strong> — un candidat n'est jamais placé sur un vœu qu'il préfère moins qu'un autre encore
            accessible : il obtient toujours le mieux classé parmi ceux qui lui restent.
          </li>
          <li>
            <strong>Code de priorité légal</strong> (article R.914-77 du code de l'éducation) — ordre A1 à E4 (A &lt; B &lt; C
            &lt; D &lt; E, puis sous-code). Un candidat de meilleur code l'emporte toujours, quels que soient le classement ou
            l'ancienneté de l'autre.
          </li>
          <li>
            <strong>Classement du chef d'établissement</strong> — à code de priorité <em>égal</em> entre deux candidats
            souhaitant le même poste, le numéro de préférence croissant (1 = préféré) donné par le chef d'établissement pour ce
            poste précis départage, dès qu'il est renseigné pour l'un des deux au moins. Un classement ne fait jamais gagner un
            candidat de code de priorité inférieur — il ne compte qu'entre candidats de même code.
          </li>
          <li>
            <strong>Ancienneté</strong> — en dernier recours, à code de priorité et classement égaux (ou tous deux absents), le
            candidat le plus ancien (en jours) l'emporte.
          </li>
        </ol>
        <p className="hint">
          Le classement étant propre à chaque (poste, candidat) — un même candidat peut être classé différemment par deux chefs
          d'établissement pour deux de ses vœux — une dérogation accordée sur un poste peut reporter en cascade un candidat déjà
          provisoirement retenu ailleurs sur un autre de ses vœux.
        </p>
      </section>
    </div>
  );
}
