import { z } from "zod";
import type { McpAuthContext } from "../../authz/context";
import type { CatalogTalentList } from "../../db/catalog";

export const listCatalogTalentsInput = z.object({}).strict();

export function listCatalogTalentsResult(
  ctx: McpAuthContext,
  args: unknown,
  list: (ctx: McpAuthContext) => Promise<CatalogTalentList>,
): Promise<CatalogTalentList> {
  if (!listCatalogTalentsInput.safeParse(args ?? {}).success) throw new Error("invalid_input");
  return list(ctx);
}
