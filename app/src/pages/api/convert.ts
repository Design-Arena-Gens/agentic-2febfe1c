import type { NextApiRequest, NextApiResponse } from 'next';
import formidable, { File, Files } from 'formidable';
import fs from 'fs/promises';
import path from 'path';
import { extractRawText } from 'mammoth';
import { stringify } from 'csv-stringify/sync';

type Paragraph = {
  id: number;
  text: string;
  wordCount: number;
  characterCount: number;
};

type StructuredDocument = {
  fileName: string;
  mimeType: string;
  plainText: string;
  metadata: {
    paragraphs: number;
    words: number;
    characters: number;
    originalSize: number;
  };
  paragraphs: Paragraph[];
};

type ConvertResponse = {
  files: Array<{
    json: StructuredDocument;
    csv: string;
  }>;
};

export const config = {
  api: {
    bodyParser: false,
  },
};

const allowedExtensions = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.pdf',
  '.docx',
  '.json',
  '.csv',
]);

type PdfParseResult = {
  text: string;
};

type PdfParseFunction = (data: Buffer) => Promise<PdfParseResult>;

let pdfParseLoader: Promise<PdfParseFunction> | null = null;

const getPdfParser = async (): Promise<PdfParseFunction> => {
  if (!pdfParseLoader) {
    pdfParseLoader = import('pdf-parse').then((mod) => {
      const candidate =
        (mod as unknown as { default?: PdfParseFunction }).default ?? mod;
      return candidate as PdfParseFunction;
    });
  }

  return pdfParseLoader;
};

const parseForm = (req: NextApiRequest): Promise<File[]> =>
  new Promise((resolve, reject) => {
    const form = formidable({
      multiples: true,
      keepExtensions: true,
    });

    form.parse(req, (err, _fields, files) => {
      if (err) {
        reject(err);
        return;
      }

      const collected: File[] = [];
      Object.values(files as Files).forEach((value) => {
        if (Array.isArray(value)) {
          collected.push(...value);
        } else if (value) {
          collected.push(value);
        }
      });

      resolve(collected);
    });
  });

const countWords = (input: string): number => {
  const trimmed = input.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

const splitIntoParagraphs = (text: string): string[] => {
  const normalizedParagraphs = text
    .split(/\r?\n\s*\r?\n/g)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (normalizedParagraphs.length > 0) {
    return normalizedParagraphs;
  }

  return text
    .split(/\r?\n/g)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
};

const fileToText = async (file: File, buffer: Buffer): Promise<string> => {
  const extension = path.extname(file.originalFilename ?? '').toLowerCase();

  if (!allowedExtensions.has(extension)) {
    throw new Error(`Unsupported file type: ${extension || 'unknown'}`);
  }

  if (extension === '.pdf') {
    const pdfParser = await getPdfParser();
    const result = await pdfParser(buffer);
    return result.text;
  }

  if (extension === '.docx') {
    const result = await extractRawText({ buffer });
    return result.value;
  }

  return buffer.toString('utf8');
};

const buildStructuredDocument = (
  text: string,
  file: File
): StructuredDocument => {
  const plainText = text.trim();
  const paragraphs = splitIntoParagraphs(plainText).map((paragraph, index) => ({
    id: index + 1,
    text: paragraph,
    wordCount: countWords(paragraph),
    characterCount: paragraph.length,
  }));

  const totalWords = paragraphs.reduce(
    (accumulator, paragraph) => accumulator + paragraph.wordCount,
    0
  );

  return {
    fileName: file.originalFilename ?? file.newFilename,
    mimeType: file.mimetype ?? 'application/octet-stream',
    plainText,
    metadata: {
      paragraphs: paragraphs.length,
      words: totalWords,
      characters: plainText.length,
      originalSize: Number(file.size ?? 0),
    },
    paragraphs,
  };
};

const documentToCsv = (document: StructuredDocument): string => {
  const records = document.paragraphs.map((paragraph) => ({
    paragraph_index: paragraph.id,
    text: paragraph.text,
    word_count: paragraph.wordCount,
    character_count: paragraph.characterCount,
  }));

  return stringify(records, {
    header: true,
  });
};

const cleanupTempFile = async (file: File) => {
  if (!file.filepath) {
    return;
  }

  try {
    await fs.unlink(file.filepath);
  } catch {
    // ignore cleanup failures
  }
};

const readFileBuffer = async (file: File): Promise<Buffer> => {
  const buffer = await fs.readFile(file.filepath);
  return buffer;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ConvertResponse | { error: string }>
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let files: File[] = [];

  try {
    files = await parseForm(req);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid upload payload',
    });
    return;
  }

  if (files.length === 0) {
    res.status(400).json({ error: 'No files provided' });
    return;
  }

  const converted = [];

  try {
    for (const file of files) {
      try {
        const buffer = await readFileBuffer(file);
        const text = await fileToText(file, buffer);
        const structured = buildStructuredDocument(text, file);
        const csv = documentToCsv(structured);
        converted.push({
          json: structured,
          csv,
        });
      } finally {
        await cleanupTempFile(file);
      }
    }
  } catch (error) {
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'An unexpected error occurred while converting files',
    });
    return;
  }

  res.status(200).json({ files: converted });
}
