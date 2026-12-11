// Code of the n8n node "Séparer les fichiers".
// The upload form sends every file of one submission in a single item.
// This turns each file into its own item, under the binary key "data",
// and keeps its name so the agent can cite the source document.

function splitFiles(items) {
  const sortie = [];
  for (const item of items) {
    for (const fichier of Object.values(item.binary || {})) {
      sortie.push({
        json: { fichier: fichier.fileName, type: fichier.mimeType },
        binary: { data: fichier },
      });
    }
  }
  if (sortie.length === 0) {
    throw new Error('Aucun fichier reçu');
  }
  return sortie;
}

module.exports = { splitFiles };
