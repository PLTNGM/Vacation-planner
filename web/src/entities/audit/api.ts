import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type { AuditProtocolParams, AuditProtocolResponse } from "@/shared/api/types";

/** Загружает единый протокол аудита (GET /api/v1/audit/protocol, #106). */
export function getAuditProtocol(
  params: AuditProtocolParams = {},
  signal?: AbortSignal,
): Promise<AuditProtocolResponse> {
  return api.get<AuditProtocolResponse>(withQueryString(endpoints.audit.protocol, params), {
    signal,
  });
}
