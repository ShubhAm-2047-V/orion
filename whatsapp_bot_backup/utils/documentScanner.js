async function scanImageToDocument(buffer) {
  return null;
}

async function handleDocumentScanCommand(cmd, mediaItems = []) {
  const clean = (cmd || "").toLowerCase().trim();
  if (!/(?:scan\s+document|scan\s+this|ocr\s+this)\b/i.test(clean)) {
    return null;
  }
  return { message: "📄 *[DOCUMENT SCANNER]* Photo document scan ready." };
}

module.exports = {
  handleDocumentScanCommand,
  scanImageToDocument,
};
