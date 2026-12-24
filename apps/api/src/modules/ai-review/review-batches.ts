import { parseReviewAnswer, type ReviewAnswer, type ReviewCandidate } from "@bet-stats/domain";

const BATCH_SIZE = 8;
const CONCURRENT_BATCHES = 2;

/** Сохраняет исходные ключи и порядок вариантов при разборе небольшими частями. */
export async function reviewBatches(
  candidates: readonly ReviewCandidate[],
  complete: (batch: readonly ReviewCandidate[]) => Promise<string>,
): Promise<ReviewAnswer | null> {
  const batches: (readonly ReviewCandidate[])[] = [];
  for (let index = 0; index < candidates.length; index += BATCH_SIZE) batches.push(candidates.slice(index, index + BATCH_SIZE));
  const answers: ReviewAnswer[] = [];
  for (let index = 0; index < batches.length; index += CONCURRENT_BATCHES) {
    const group = await Promise.all(batches.slice(index, index + CONCURRENT_BATCHES).map(async (batch) =>
      parseReviewAnswer(await complete(batch), batch)));
    if (group.some((answer) => answer === null)) return null;
    answers.push(...group as ReviewAnswer[]);
  }
  if (answers.length === 0) return null;
  return {
    summary: answers.map((answer) => answer.summary).filter(Boolean).join(" ").slice(0, 500),
    picks: answers.flatMap((answer) => answer.picks),
  };
}
