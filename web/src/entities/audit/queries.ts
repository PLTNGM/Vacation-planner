import { useQuery } from "@tanstack/react-query";

import type { AuditProtocolParams, AuditProtocolResponse } from "@/shared/api/types";

import { getAuditProtocol } from "./api";

/** Ключи TanStack Query для единого протокола аудита. */
export const auditKeys = {
  all: ["audit"] as const,
  protocols: () => [...auditKeys.all, "protocol"] as const,
  protocol: (params: AuditProtocolParams) => [...auditKeys.protocols(), params] as const,
};

/** Запрос единого протокола аудита с серверной фильтрацией и пагинацией. */
export function useAuditProtocolQuery(
  params: AuditProtocolParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AuditProtocolResponse>({
    queryKey: auditKeys.protocol(params),
    queryFn: ({ signal }) => getAuditProtocol(params, signal),
    enabled: options?.enabled ?? true,
  });
}
