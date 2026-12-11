// Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const { splitFiles } = require('../src/split-files');
const workflow = require('../workflow/rag-agent-workflow.json');

const file = (fileName, mimeType) => ({ fileName, mimeType, data: '...' });
const byName = (name) => workflow.nodes.find((n) => n.name === name);
const targetsOf = (name, type) =>
  (workflow.connections[name]?.[type] || []).flat().map((c) => c.node);

test('splitFiles: one item per uploaded file, with its name kept', () => {
  const items = [{
    json: {},
    binary: {
      documents_0: file('procedures.md', 'text/markdown'),
      documents_1: file('ventes.csv', 'text/csv'),
    },
  }];
  const out = splitFiles(items);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out.map((i) => i.json.fichier), ['procedures.md', 'ventes.csv']);
  assert.ok(out.every((i) => Object.keys(i.binary).join() === 'data'));
});

test('splitFiles: refuses a submission without files', () => {
  assert.throws(() => splitFiles([{ json: {} }]), /Aucun fichier/);
});

test('workflow: ingestion and search use the same vector store', () => {
  const insert = byName('Indexer dans la base vectorielle');
  const search = byName('documents_entreprise');
  assert.strictEqual(insert.parameters.mode, 'insert');
  assert.strictEqual(search.parameters.mode, 'retrieve-as-tool');
  assert.strictEqual(insert.parameters.memoryKey.value, search.parameters.memoryKey.value);
});

test('workflow: documents and questions are embedded with the same model', () => {
  const a = byName('Embeddings Gemini (ingestion)').parameters.modelName;
  const b = byName('Embeddings Gemini (recherche)').parameters.modelName;
  assert.strictEqual(a, b);
  assert.match(a, /gemini-embedding-001$/);
});

test('workflow: the chat model is pinned to a free-tier friendly Gemini model', () => {
  const model = byName('Modèle Gemini').parameters;
  assert.strictEqual(model.modelName, 'models/gemini-3.5-flash-lite');
  assert.strictEqual(model.options.temperature, 0.2);
});

test('workflow: every AI sub-node is plugged into the right parent', () => {
  const agent = "Agent IA de l'entreprise";
  assert.deepStrictEqual(targetsOf('Modèle Gemini', 'ai_languageModel'), [agent]);
  assert.deepStrictEqual(targetsOf('Mémoire de conversation', 'ai_memory'), [agent]);
  assert.deepStrictEqual(targetsOf('documents_entreprise', 'ai_tool'), [agent]);
  assert.deepStrictEqual(targetsOf('Découpage en extraits', 'ai_textSplitter'), ['Lecteur de documents']);
  assert.deepStrictEqual(targetsOf('Lecteur de documents', 'ai_document'), ['Indexer dans la base vectorielle']);
  assert.deepStrictEqual(targetsOf('Embeddings Gemini (recherche)', 'ai_embedding'), ['documents_entreprise']);
});

test('workflow: the loader reads the field written by the Code node and tags the source', () => {
  const loader = byName('Lecteur de documents').parameters;
  assert.strictEqual(loader.binaryDataKey, 'data');
  const meta = loader.options.metadata.metadataValues[0];
  assert.strictEqual(meta.name, 'fichier');
  assert.match(meta.value, /\$json\.fichier/);
});

test('workflow: no credentials or secrets are shipped in the file', () => {
  const text = JSON.stringify(workflow);
  assert.ok(workflow.nodes.every((n) => !n.credentials));
  assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20,}/);
});
