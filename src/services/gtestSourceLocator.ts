import * as fs from 'fs/promises';
import * as path from 'path';
import { GTestCaseInfo } from '../models';
import { TextEncoding, decodeTextBufferForEncoding } from '../utils';

export interface GTestSourceLocation {
  readonly filePath: string;
  readonly line: number;
  readonly character: number;
}

interface IndexedMacroMatch {
  readonly suite: string;
  readonly name: string;
  readonly location: GTestSourceLocation;
}

const sourceFileExtensions = new Set([
  '.c',
  '.cc',
  '.cpp',
  '.cxx',
  '.h',
  '.hh',
  '.hpp',
  '.hxx',
]);

const gtestMacroPattern = /\b(?:TEST|TEST_F|TEST_P|TYPED_TEST|TYPED_TEST_P)\s*\(\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)/g;

const LINE_FEED_CHAR_CODE = 10;

export async function findGTestSourceLocation(
  testCase: GTestCaseInfo,
  sourceFiles: readonly string[],
): Promise<GTestSourceLocation | undefined> {
  const locations = await findGTestSourceLocations([testCase], sourceFiles);
  return locations.get(testCase.filter);
}

export async function findGTestSourceLocations(
  testCases: readonly GTestCaseInfo[],
  sourceFiles: readonly string[],
): Promise<Map<string, GTestSourceLocation>> {
  const locations = new Map<string, GTestSourceLocation>();
  if (testCases.length === 0 || sourceFiles.length === 0) {
    return locations;
  }

  const requestedMatches = new Map<string, string[]>();
  for (const testCase of testCases) {
    for (const suiteCandidate of getSuiteCandidates(testCase.suite)) {
      for (const nameCandidate of getNameCandidates(testCase.name)) {
        const key = createCandidateKey(suiteCandidate, nameCandidate);
        const filters = requestedMatches.get(key) ?? [];
        if (!filters.includes(testCase.filter)) {
          filters.push(testCase.filter);
        }
        requestedMatches.set(key, filters);
      }
    }
  }

  for (const sourceFile of sourceFiles) {
    if (!isCxxSourceFile(sourceFile)) {
      continue;
    }

    const contents = await readTextFileCandidates(sourceFile);
    if (contents.length === 0) {
      continue;
    }

    for (const content of contents) {
      for (const match of findMacroMatches(content, sourceFile)) {
        const filters = requestedMatches.get(createCandidateKey(match.suite, match.name));
        if (!filters) {
          continue;
        }

        for (const filter of filters) {
          if (!locations.has(filter)) {
            locations.set(filter, match.location);
          }
        }
      }
    }
  }

  return locations;
}

export function selectSourceTextDecodings(content: Uint8Array): string[] {
  const buffer = Buffer.from(content);

  const bomEncoding = findBomEncoding(buffer);
  if (bomEncoding) {
    const decoded = tryDecode(buffer, bomEncoding);
    if (decoded !== undefined) {
      return [decoded];
    }
  }

  if (buffer.includes(0)) {
    const utf16Decodings = (['utf16le', 'utf16be'] as const)
      .map((encoding) => tryDecode(buffer, encoding))
      .filter((decoded): decoded is string => decoded !== undefined);
    if (utf16Decodings.length > 0) {
      // A stray NUL does not guarantee UTF-16. Keep UTF-8/GB18030 as a
      // fallback so otherwise valid source files remain searchable.
      return [...utf16Decodings, ...selectFallbackDecodings(buffer)];
    }
  }

  return selectFallbackDecodings(buffer);
}

function selectFallbackDecodings(buffer: Buffer): string[] {
  for (const encoding of ['utf8', 'gb18030'] as const) {
    const decoded = tryDecode(buffer, encoding);
    if (decoded !== undefined) {
      return [decoded];
    }
  }

  return [];
}

function tryDecode(buffer: Buffer, encoding: TextEncoding): string | undefined {
  try {
    return decodeTextBufferForEncoding(buffer, encoding).replace(/^\uFEFF/, '');
  } catch {
    return undefined;
  }
}

function findBomEncoding(buffer: Buffer): TextEncoding | undefined {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return 'utf8';
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return 'utf16le';
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return 'utf16be';
  }
  return undefined;
}

function findMacroMatches(content: string, filePath: string): IndexedMacroMatch[] {
  const matches: IndexedMacroMatch[] = [];
  gtestMacroPattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  let scannedIndex = 0;
  let line = 0;
  let lineStart = 0;

  while ((match = gtestMacroPattern.exec(content)) !== null) {
    for (let index = scannedIndex; index < match.index; index += 1) {
      if (content.charCodeAt(index) === LINE_FEED_CHAR_CODE) {
        line += 1;
        lineStart = index + 1;
      }
    }
    scannedIndex = match.index;

    const [, suite, name] = match;
    matches.push({
      suite,
      name,
      location: {
        filePath,
        line,
        character: match.index - lineStart,
      },
    });
  }

  return matches;
}

function getSuiteCandidates(suite: string): string[] {
  const candidates = new Set<string>([suite]);
  const suiteParts = suite.split('/').filter(Boolean);
  for (const suitePart of suiteParts) {
    candidates.add(suitePart);
  }

  return [...candidates];
}

function getNameCandidates(testName: string): string[] {
  const candidates = new Set<string>([testName]);
  const nameParts = testName.split('/').filter(Boolean);
  if (nameParts[0]) {
    candidates.add(nameParts[0]);
  }

  return [...candidates];
}

function createCandidateKey(suite: string, name: string): string {
  return `${suite}\u0000${name}`;
}

function isCxxSourceFile(filePath: string): boolean {
  return sourceFileExtensions.has(path.extname(filePath).toLowerCase());
}

async function readTextFileCandidates(filePath: string): Promise<string[]> {
  try {
    const content = await fs.readFile(filePath);
    return selectSourceTextDecodings(content);
  } catch {
    return [];
  }
}
