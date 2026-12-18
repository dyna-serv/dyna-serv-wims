import "server-only";

import postgres from "postgres";
import { ASSISTANT_KNOWLEDGE } from "../lib/ai/retrieval/knowledge";
import {
  createQueryEmbedding,
  embeddingPolicyIsReady,
  resolveEmbeddingPolicy,
} from "../lib/ai/provider/openai-embeddings";

/** Operator-run, compile-time corpus indexer. Never accepts arbitrary text. */
export async function indexAssistantKnowledgeVectors(): Promise<{ indexed: number }> {
  const policy = resolveEmbeddingPolicy();
  const disclosureVersion = process.env.OPENAI_EMBEDDINGS_DISCLOSURE_VERSION ?? null;
  const databaseUrl = process.env.ASSISTANT_KNOWLEDGE_INDEXER_DATABASE_URL;
  if (!embeddingPolicyIsReady(policy, disclosureVersion)) throw new Error("assistant_knowledge_indexing_disabled");
  if (!databaseUrl) throw new Error("assistant_knowledge_indexer_database_not_configured");

  // The dedicated database login is EXECUTE-only for the two fixed RPCs. It is
  // never the Supabase service_role key and does not have table SELECT/DML.
  const db = postgres(databaseUrl, { max: 1, prepare: false, connect_timeout: 5 });
  try {
    let indexed = 0;
    for (const document of ASSISTANT_KNOWLEDGE.filter((item) => item.audience !== "party" && !item.requiredCapabilities.includes("reporting.party_read"))) {
      const embedding = await createQueryEmbedding(document.text, {
        policy,
        acknowledgedDisclosureVersion: disclosureVersion,
        userId: "assistant-knowledge-indexer",
      });
      const vector = `[${embedding.join(",")}]`;
      await db.begin(async (tx) => {
        await tx`select ai_internal.delete_assistant_knowledge_vectors(${document.id})`;
        await tx`select ai_internal.upsert_assistant_knowledge_vector(
          ${document.id}, ${document.version}, ${document.audience},
          ${[...document.requiredCapabilities]}, 'text-embedding-3-small',
          ${vector}::extensions.vector
        )`;
      });
      indexed += 1;
    }
    return { indexed };
  } finally {
    await db.end({ timeout: 2 });
  }
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/index-assistant-knowledge-vectors.ts")) {
  indexAssistantKnowledgeVectors().then(({ indexed }) => {
    process.stdout.write(`Indexed ${indexed} approved assistant knowledge documents.\n`);
  }).catch(() => {
    process.stderr.write("Assistant knowledge indexing did not run. Check the configured privacy gates and operator database access.\n");
    process.exitCode = 1;
  });
}
