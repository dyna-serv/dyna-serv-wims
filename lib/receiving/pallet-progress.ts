export type ReceivingCartonLineProgress = {
  expected: number;
  committed: number;
  staged: number;
  committedAtLine: boolean;
};

export function summarizeReceivingCartons(
  lines: ReceivingCartonLineProgress[],
  stagedPalletCount: number,
  invalidLineCount: number,
) {
  const expected = lines.reduce((sum, line) => sum + line.expected, 0);
  const committed = lines.reduce((sum, line) => sum + line.committed, 0);
  const staged = lines.reduce((sum, line) => sum + line.staged, 0);
  const unallocated = Math.max(0, expected - committed - staged);
  const complete = lines.length > 0
    && invalidLineCount === 0
    && stagedPalletCount === 0
    && lines.every((line) => line.committedAtLine)
    && committed >= expected;

  return { expected, committed, staged, unallocated, complete };
}
