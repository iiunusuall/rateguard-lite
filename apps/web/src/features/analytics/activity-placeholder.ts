/**
 * Activity list placeholder retention (RG-2026-09).
 * Keep previous rows only for pagination within the same org/project/range/status.
 */
export function keepActivityPlaceholder<T>(input: {
  previousData: T | undefined;
  previousQueryKey: readonly unknown[] | undefined;
  orgId: string;
  projectId: string;
  range: string;
  status?: string;
}): T | undefined {
  if (input.previousData === undefined || !input.previousQueryKey) {
    return undefined;
  }

  const [ns, resource, prevOrgId, prevProjectId, prevRange, , prevStatus] =
    input.previousQueryKey;

  if (ns !== 'analytics' || resource !== 'activity') {
    return undefined;
  }

  if (
    prevOrgId !== input.orgId ||
    prevProjectId !== input.projectId ||
    prevRange !== input.range ||
    prevStatus !== input.status
  ) {
    return undefined;
  }

  return input.previousData;
}
