import { extractText, getDocumentProxy } from 'unpdf';

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text || '').trim();
  } finally {
    await pdf.loadingTask.destroy();
  }
}
