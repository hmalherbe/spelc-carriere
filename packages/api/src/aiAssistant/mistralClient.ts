/**
 * Thin wrapper over Mistral's chat completions API (https://api.mistral.ai/v1/chat/completions).
 * No SDK dependency — same reasoning as mailing/brevo.ts: a single REST call is trivial to mock in
 * tests and keeps the door open to swapping providers later.
 */

export class MistralConfigError extends Error {}

export interface MistralChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// Un modèle "raisonneur" (ex. magistral-*, ou mistral-medium-3.5+ avec reasoning_effort != "none")
// renvoie `content` sous forme d'un tableau de blocs (bloc "thinking" = trace de raisonnement interne,
// bloc "text" = réponse finale) plutôt qu'une simple chaîne — cause réelle d'un crash en prod
// (`rawSql.trim is not a function` dans sqlSafety.ts, remonté en "Erreur interne du serveur"
// générique faute d'être rattrapé comme une MistralConfigError/UnsafeSqlError). On ne garde que les
// blocs "text" ; la trace de raisonnement n'a rien à faire dans le SQL généré ou le résumé.
interface MistralContentChunk {
  type: string;
  text?: string;
}

function extractTextContent(content: unknown): string | null {
  if (typeof content === "string") return content.trim() || null;
  if (Array.isArray(content)) {
    const text = (content as MistralContentChunk[])
      .filter((chunk) => chunk?.type === "text" && typeof chunk.text === "string")
      .map((chunk) => chunk.text)
      .join("");
    return text.trim() || null;
  }
  return null;
}

/** Sends one chat completion request and returns the assistant's raw text content. Throws on any
 * non-2xx response or an unexpected/empty response shape. */
export async function callMistralChat(apiKey: string, model: string, messages: MistralChatMessage[]): Promise<string> {
  const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, messages, temperature: 0 }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Échec de l'appel à l'API Mistral (HTTP ${res.status}): ${body}`);
  }

  const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = extractTextContent(data.choices?.[0]?.message?.content);
  if (!content) throw new Error("Réponse de l'API Mistral vide ou inattendue");
  return content;
}
