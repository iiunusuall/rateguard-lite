/**
 * Activity list placeholder retention (RG-2026-09).
 * Keep previous rows only for pagination within the same org/project/range.
 */
export function keepActivityPlaceholder<T>(input: {
  previousData: T | undefined;
  previousQueryKey: readonly unknown[] | undefined;
  orgId: string;
  projectId: string;
  range: string;
}): T | undefined {
  if (input.previousData === undefined || !input.previousQueryKey) {
    return undefined;
  }

  const [ns, resource, prevOrgId, prevProjectId, prevRange] =
    input.previousQueryKey;

  if (ns !== 'analytics' || resource !== 'activity') {
    return undefined;
  }

  if (
    prevOrgId !== input.orgId ||
    prevProjectId !== input.projectId ||
    prevRange !== input.range
  ) {
    return undefined;
  }

  return input.previousData;
}
