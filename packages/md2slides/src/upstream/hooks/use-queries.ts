// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow override: only md2slides' template queries; repositories and commits are TaskFlow's.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TemplateFilter, TemplateRecord } from "../engine/types";
import { useServices } from "../app-shell/services";

export const queryKeys = {
  templates: (f: TemplateFilter) => ["md2slides", "templates", f] as const,
  templatesAll: ["md2slides", "templates"] as const,
};

/** Paged template search, executed by the Wasm store. */
export function useTemplatesQuery(filter: TemplateFilter) {
  const { templates } = useServices();
  return useQuery({ queryKey: queryKeys.templates(filter), queryFn: () => templates.query(filter), placeholderData: keepPreviousData });
}

export function useSaveTemplate() {
  const { templates } = useServices();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: TemplateRecord) => templates.save(t),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.templatesAll }),
  });
}
