/** Why a file cannot be read as a model, in one line to go after its name. */
import { MAX_TRIANGLES } from '../core/sampling.ts';
import { t } from '../text/index.ts';
import type { ModelError } from './common.ts';
import { FORMATS } from './model.ts';

/** The formats read, as a message names them. */
export const formatList = () => FORMATS.map((format) => `.${format}`).join(' ');

export function modelMessage({ code, detail }: Pick<ModelError, 'code' | 'detail'>): string {
  const words = t.models;
  switch (code) {
    case 'empty':
      return words.empty;
    case 'unknown-format':
      return detail ? words.otherFormat(detail, formatList()) : words.unknownFormat(formatList());
    case 'not-that-format':
      return words.notThatFormat(detail, formatList());
    case 'truncated':
      return detail === 'STL' ? words.truncatedStl : words.truncated;
    case 'malformed':
      return detail ? words.malformedAt(detail) : words.malformed;
    case 'unsupported':
      return words.unsupported(detail);
    case 'missing-file':
      return words.missingFile(detail);
    case 'no-triangles':
      return words.noTriangles;
    case 'too-many-triangles':
      return words.tooManyTriangles(detail, MAX_TRIANGLES);
  }
}
