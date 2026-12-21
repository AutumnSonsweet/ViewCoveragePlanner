/** What went wrong in a worker, as it is passed to the page and said there. */
import { PlanError } from '../core/scene.ts';
import { ConstraintError } from '../core/space.ts';
import { ModelError, type ModelErrorCode } from '../io/common.ts';
import { modelMessage } from '../io/message.ts';
import { t } from '../text/index.ts';
import { PAGE_TRIANGLES } from './files.ts';

export type Fault =
  | { kind: 'model'; code: ModelErrorCode; detail: string }
  | { kind: 'plan'; code: string; detail: string }
  | { kind: 'constraint' | 'memory' | 'unreadable' | 'broken'; detail: string };

export function faultOf(error: unknown): Fault {
  if (error instanceof ModelError) return { kind: 'model', code: error.code, detail: error.detail };
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof PlanError) return { kind: 'plan', code: error.code, detail };
  if (error instanceof ConstraintError) return { kind: 'constraint', detail };
  if (error instanceof RangeError) return { kind: 'memory', detail };
  return { kind: 'broken', detail };
}

/** Why a model could not be opened or planned for, in one line. */
export function faultText(fault: Fault): string {
  const words = t.problems;
  const { kind, detail } = fault;
  if (kind === 'model') {
    const text = modelMessage(fault);
    return fault.code === 'missing-file' ? t.models.importTogether(text) : text;
  }
  if (kind === 'plan') {
    switch (fault.code) {
      case 'no-area':
        return words.noArea;
      case 'all-transparent':
        return words.allTransparent;
      case 'page-triangles':
        return words.tooManyTriangles(Number(detail.split(': ')[1]), PAGE_TRIANGLES);
      case 'more-given-than-views':
        return words.moreGiven;
      case 'too-large':
        return words.tooMuch;
    }
  }
  if (kind === 'constraint') return words.invalid(detail);
  if (kind === 'memory') return words.noMemory;
  if (kind === 'unreadable') return words.unreadable;
  // A thread that does not start says nothing.
  return words.broken(detail || words.noThread);
}
