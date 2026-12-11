// Builds workflow/rag-agent-workflow.json from the sources in src/.
// Run: node scripts/build_workflow.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const L = '@n8n/n8n-nodes-langchain.';
const STORE = { __rl: true, mode: 'id', value: 'documents_entreprise' };
// Written as an expression ("=..."): n8n's model dropdown does not always list
// gemini-embedding-001 for free-tier keys and would flag the fixed value.
const EMBEDDING_MODEL = '=models/gemini-embedding-001';
// Flash Lite: highest free-tier rate limit, enough for an agent that calls
// the model several times per question.
const CHAT_MODEL = 'models/gemini-3.5-flash-lite';

// Stable ids, so the file does not change on every build.
const id = (seed) => {
  const h = crypto.createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

const splitSource = fs
  .readFileSync(path.join(ROOT, 'src/split-files.js'), 'utf8')
  .split('module.exports')[0]
  .trim();
const jsCode = `${splitSource}\n\nreturn splitFiles($input.all());\n`;
const systemMessage = fs.readFileSync(path.join(ROOT, 'src/system-prompt.md'), 'utf8').trim();

const node = (name, type, typeVersion, position, parameters, extra = {}) => ({
  id: id(name), name, type, typeVersion, position, parameters, ...extra,
});

const nodes = [
  node('Note ingestion', 'n8n-nodes-base.stickyNote', 1, [-80, -260], {
    width: 1180, height: 840, color: 4,
    content: "## 1. Ingestion des documents\nOuvre le formulaire (bouton Execute workflow ou URL de production), dépose les fichiers de l'entreprise (PDF, Word, TXT, CSV, Markdown).\nChaque fichier est découpé en extraits, transformé en vecteurs (embeddings Gemini) et rangé dans la base vectorielle **documents_entreprise**.",
  }),
  node('Note agent', 'n8n-nodes-base.stickyNote', 1, [-80, 620], {
    width: 1180, height: 820, color: 5,
    content: "## 2. Agent IA de l'entreprise\nPose tes questions dans le chat (bouton Open chat). L'agent cherche les passages pertinents dans la base vectorielle, répond en citant ses sources et propose des points à retenir.\n\n⚠️ La base en mémoire se vide si l'instance redémarre : pour la production, remplacer par Postgres PGVector (Neon), Supabase ou Qdrant.",
  }),

  // 1. Ingestion
  node('Formulaire de dépôt', 'n8n-nodes-base.formTrigger', 2.8, [0, 0], {
    formTitle: "Base de connaissances de l'entreprise",
    formDescription: "Déposez les documents que l'assistant IA doit connaître.",
    formFields: { values: [{
      fieldLabel: 'Documents', fieldName: 'documents', fieldType: 'file',
      multipleFiles: true, acceptFileTypes: '.pdf,.docx,.txt,.csv,.md', requiredField: true,
    }] },
    responseMode: 'lastNode',
    options: {},
  }, { webhookId: id('form-webhook') }),
  node('Séparer les fichiers', 'n8n-nodes-base.code', 2, [240, 0], { jsCode }),
  node('Indexer dans la base vectorielle', L + 'vectorStoreInMemory', 1.4, [500, 0], {
    mode: 'insert', memoryKey: STORE,
  }),
  node('Embeddings Gemini (ingestion)', L + 'embeddingsGoogleGemini', 1, [400, 240], {
    modelName: EMBEDDING_MODEL,
  }),
  node('Lecteur de documents', L + 'documentDefaultDataLoader', 1.1, [640, 240], {
    dataType: 'binary', binaryMode: 'specificField', binaryDataKey: 'data',
    loader: 'auto', textSplittingMode: 'custom',
    options: { metadata: { metadataValues: [{ name: 'fichier', value: '={{ $json.fichier }}' }] } },
  }),
  node('Découpage en extraits', L + 'textSplitterRecursiveCharacterTextSplitter', 1, [740, 400], {
    chunkSize: 1000, chunkOverlap: 200, options: {},
  }),

  // 2. Question answering
  node('Chat avec les collaborateurs', L + 'chatTrigger', 1.5, [0, 820], { options: {} },
    { webhookId: id('chat-webhook') }),
  node("Agent IA de l'entreprise", L + 'agent', 3.1, [300, 820], { options: { systemMessage } }),
  node('Modèle Gemini', L + 'lmChatGoogleGemini', 1.2, [180, 1060], {
    modelName: CHAT_MODEL, options: { temperature: 0.2 },
  }),
  node('Mémoire de conversation', L + 'memoryBufferWindow', 1.4, [340, 1060], { contextWindowLength: 10 }),
  node('documents_entreprise', L + 'vectorStoreInMemory', 1.4, [560, 1060], {
    mode: 'retrieve-as-tool',
    toolDescription: "Recherche dans les documents internes de l'entreprise (procédures, rapports, contrats, chiffres, politiques). À utiliser pour toute question sur l'entreprise.",
    memoryKey: STORE, topK: 6,
  }),
  node('Embeddings Gemini (recherche)', L + 'embeddingsGoogleGemini', 1, [640, 1220], {
    modelName: EMBEDDING_MODEL,
  }),
];

const to = (target, type = 'main') => ({ [type]: [[{ node: target, type, index: 0 }]] });
const connections = {
  'Formulaire de dépôt': to('Séparer les fichiers'),
  'Séparer les fichiers': to('Indexer dans la base vectorielle'),
  'Embeddings Gemini (ingestion)': to('Indexer dans la base vectorielle', 'ai_embedding'),
  'Lecteur de documents': to('Indexer dans la base vectorielle', 'ai_document'),
  'Découpage en extraits': to('Lecteur de documents', 'ai_textSplitter'),
  'Chat avec les collaborateurs': to("Agent IA de l'entreprise"),
  'Modèle Gemini': to("Agent IA de l'entreprise", 'ai_languageModel'),
  'Mémoire de conversation': to("Agent IA de l'entreprise", 'ai_memory'),
  documents_entreprise: to("Agent IA de l'entreprise", 'ai_tool'),
  'Embeddings Gemini (recherche)': to('documents_entreprise', 'ai_embedding'),
};

const workflow = {
  name: 'Agent IA documents entreprise (RAG)',
  nodes,
  connections,
  settings: { executionOrder: 'v1' },
  pinData: {},
};

const out = path.join(ROOT, 'workflow/rag-agent-workflow.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log(`wrote ${path.relative(ROOT, out)} (${nodes.length} nodes)`);
