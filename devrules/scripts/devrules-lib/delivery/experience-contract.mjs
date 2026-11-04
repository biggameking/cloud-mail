/**
 * The experience gate for schema v3 delivery packets.
 *
 * Why this lives in the delivery contract rather than in rule prose:
 * `hooks/gate-registry.json` is a compiled projection of rule frontmatter and
 * `rules/self-iteration-delivery.md` is already `mode: enforce`. A concurrent
 * audit found 105 of 108 documents claiming a machine-enforced gate were
 * text-only. So the experience outcome is attached to a gate that already runs
 * on every delivery packet, instead of adding another declaration that nothing
 * evaluates.
 *
 * Two design commitments:
 *
 * 1. `none` is a first-class answer. The failure mode being avoided is
 *    *manufactured* lessons, so declaring "this change taught nothing reusable"
 *    costs exactly one substantive sentence and no more.
 * 2. A *claimed* lesson must be verifiable in the file that is supposed to hold
 *    it. Without that cross-check the field degrades into a formality — an
 *    assertion no one can falsify. An unreadable lessons file therefore fails
 *    closed rather than passing by default.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { issue, object, requireEnum, requireKnownFields, requireText } from './field-validation.mjs';

export const EXPERIENCE_OUTCOMES = Object.freeze(['produced', 'none']);
export const EXPERIENCE_REASON_MIN_LENGTH = 30;
export const EXPERIENCE_LESSON_REF_MIN_LENGTH = 8;
export const EXPERIENCE_ALLOWED_FIELDS = Object.freeze(['outcome', 'reason', 'lessons', 'notes']);
export const EXPERIENCE_LESSON_ALLOWED_FIELDS = Object.freeze(['reference', 'statement']);

/**
 * Reasons that are shapes of a reason rather than reasons. Keeping `none` cheap
 * must not make it content-free, or the gate becomes decorative again.
 */
const NON_REASONS = Object.freeze([
  'n/a', 'na', 'none', 'null', 'nil', 'tbd', 'todo', 'reason', 'reasons', 'no', 'nope',
  'no reason', 'no lessons', 'nothing', 'see above', 'as above', 'same as before',
  '无', '无理由', '没有', '暂无', '略', '同上', '待定', '不适用',
]);

// Packets created from this date must cite a lesson their own change added or
// modified; earlier packets keep the complete-title check only.
export const EXPERIENCE_LESSON_CHANGE_REQUIRED_FROM = '2026-09-28';

/** The packet lives at `<root>/delivery/changes/<changeId>/manifest.json`. */
function readLessonsSource(manifestPath) {
  const root = path.resolve(path.dirname(manifestPath), '..', '..', '..');
  const candidate = path.join(root, 'memory', 'lessons.md');
  try {
    return { root, path: candidate, available: true, text: fs.readFileSync(candidate, 'utf8') };
  } catch {
    return { root, path: candidate, available: false, text: '' };
  }
}

// A lesson is one `## <title>` section of memory/lessons.md, cited by its
// complete title or by a stable `LRN-YYYYMMDD-NNN` id written inside it.
const STABLE_LESSON_ID = /^LRN-\d{8}-\d{3}$/;

function lessonSection(text, reference) {
  const lines = String(text || '').split('\n');
  const headings = lines.flatMap((line, index) => (line.startsWith('## ') ? [index] : []));
  const start = STABLE_LESSON_ID.test(reference)
    ? headings.find((index, position) => lines.slice(index, headings[position + 1] ?? lines.length)
      .some((line) => new RegExp(`(?:^|[^\\w-])${reference}(?:$|[^\\w-])`).test(line)))
    : headings.find((index) => lines[index].slice(3).trim() === reference);
  if (start === undefined) return null;
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start, next < 0 ? lines.length : next).join('\n').trim();
}

function lessonsAtCommit(root, commit) {
  if (!/^[0-9a-f]{7,64}$/i.test(String(commit || ''))) return null;
  try {
    return execFileSync('git', ['-C', root, 'show', `${commit}:memory/lessons.md`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function validateDeclaredLessons(lessons, manifestPath, errors, manifest = {}) {
  const source = readLessonsSource(manifestPath);
  const requireChange = String(manifest.createdAt || '').slice(0, 10) >= EXPERIENCE_LESSON_CHANGE_REQUIRED_FROM;
  let baseText;
  const seen = new Set();
  for (const [index, lesson] of lessons.entries()) {
    const field = `experience.lessons[${index}]`;
    if (!object(lesson)) { issue(errors, field, 'must be an object'); continue; }
    requireKnownFields(errors, lesson, field, EXPERIENCE_LESSON_ALLOWED_FIELDS);
    const reference = requireText(errors, lesson.reference, `${field}.reference`, { max: 300 });
    requireText(errors, lesson.statement, `${field}.statement`, { max: 600 });
    if (reference && reference.length < EXPERIENCE_LESSON_REF_MIN_LENGTH) {
      issue(errors, `${field}.reference`, 'is too short to identify a lesson');
    }
    if (reference && seen.has(reference)) issue(errors, `${field}.reference`, `duplicates lesson reference ${reference}`);
    seen.add(reference);
    if (!reference) continue;
    if (!source.available) {
      issue(errors, `${field}.reference`, 'cannot be verified because memory/lessons.md could not be read from the packet repository root');
    } else if (lessonSection(source.text, reference) === null) {
      issue(errors, `${field}.reference`, 'must be the complete title of a memory/lessons.md heading or a stable LRN id inside one; a produced lesson must be verifiable in the file that holds it');
    } else if (requireChange) {
      if (baseText === undefined) baseText = lessonsAtCommit(source.root, manifest.source?.baseCommit);
      if (baseText === null) {
        issue(errors, `${field}.reference`, 'cannot be proven new or modified: memory/lessons.md is unreadable at source.baseCommit');
      } else if (lessonSection(baseText, reference) === lessonSection(source.text, reference)) {
        issue(errors, `${field}.reference`, 'was not added or modified by this change; cite a lesson this change produced');
      }
    }
  }
}

/**
 * Validate the `experience` block. Self-contained: returns its own issues so the
 * caller can merge them into the manifest-level error list.
 *
 * Missing declaration: an error from schema v3, a warning before it. Legacy
 * packets must not break merely because the gate became required.
 */
export function validateExperienceDeclaration(manifest, manifestPath) {
  const errors = [];
  const warnings = [];
  const required = Number(manifest.schemaVersion) >= 3;
  const value = manifest.experience;

  if (value === undefined) {
    if (required) {
      issue(errors, 'experience', 'is required for schemaVersion 3: declare outcome "produced" with verifiable lesson references, or "none" with a substantive reason');
    } else {
      warnings.push({ field: 'experience', message: 'packet predates the required experience gate and declares no experience outcome' });
    }
    return { errors, warnings, outcome: '', lessons: 0 };
  }
  if (!object(value)) {
    issue(errors, 'experience', 'must be an object');
    return { errors, warnings, outcome: '', lessons: 0 };
  }

  requireKnownFields(errors, value, 'experience', EXPERIENCE_ALLOWED_FIELDS);
  const outcome = requireText(errors, value.outcome, 'experience.outcome', { max: 40 });
  requireEnum(errors, value.outcome, 'experience.outcome', EXPERIENCE_OUTCOMES);
  if (value.notes !== undefined) requireText(errors, value.notes, 'experience.notes');
  const lessons = Array.isArray(value.lessons) ? value.lessons : [];

  if (value.outcome === 'none') {
    const reason = requireText(errors, value.reason, 'experience.reason', { max: 2000 });
    const normalized = reason.toLowerCase().replace(/[.。!！\s]+$/g, '');
    if (reason && reason.length < EXPERIENCE_REASON_MIN_LENGTH) {
      issue(errors, 'experience.reason', `must be at least ${EXPERIENCE_REASON_MIN_LENGTH} characters`);
    } else if (reason && NON_REASONS.includes(normalized)) {
      issue(errors, 'experience.reason', 'must state why no reusable lesson was produced, not a placeholder');
    }
    if (lessons.length) issue(errors, 'experience.lessons', 'must be empty when experience.outcome is "none"');
  }

  if (value.outcome === 'produced') {
    if (value.reason !== undefined) requireText(errors, value.reason, 'experience.reason', { max: 2000 });
    if (!Array.isArray(value.lessons) || value.lessons.length === 0) {
      issue(errors, 'experience.lessons', 'must reference at least one produced lesson when outcome is "produced"');
    } else {
      validateDeclaredLessons(lessons, manifestPath, errors, manifest);
    }
  }

  return { errors, warnings, outcome, lessons: lessons.filter(object).length };
}
