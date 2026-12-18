import { z } from 'zod';
import { DomainError } from '../../../core/domain/domain-error.js';
import { cleanAnswer } from './ai-prompts.js';

const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => cleanAnswer(value, max))
    .pipe(z.string().min(1));
const schema = z.strictObject({
  summary: text(2000),
  decisions: z.array(text(400)).max(40),
  actionItems: z
    .array(
      z.strictObject({
        text: text(200),
        owner: text(120).optional(),
        priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(),
        due: z.iso.date().optional(),
      }),
    )
    .max(40),
});

export function parseMeetingResult(answer: string) {
  try {
    return schema.parse(JSON.parse(answer));
  } catch {
    throw DomainError.invalid('The AI returned invalid meeting minutes. Please try again.');
  }
}
