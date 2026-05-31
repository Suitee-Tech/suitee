export interface PartyLike {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  document?: string;
  is_primary?: boolean;
  share_pct?: number;
  [key: string]: any;
}

export interface PartyLoopItem {
  id?: string;
  name: string;
  email: string;
  phone: string;
  document: string;
  is_primary: boolean;
  share_pct?: number;
}

export const PARTY_DEFAULT_PLACEHOLDER = "______________________";

export const MAX_PARTIES_PER_ROLE = 5;

export function toPartyLoopItem(p: PartyLike, placeholder = PARTY_DEFAULT_PLACEHOLDER): PartyLoopItem {
  return {
    id: p.id,
    name: p.name || placeholder,
    email: p.email || placeholder,
    phone: p.phone || placeholder,
    document: p.document || placeholder,
    is_primary: !!p.is_primary,
    share_pct: typeof p.share_pct === "number" ? p.share_pct : undefined,
  };
}

// buildRoleLegacy emits the docxtemplater-friendly variables for a single party
// role: aggregate fields (count, names_list, primary_name) plus indexed
// suffixed fields up to MAX_PARTIES_PER_ROLE. Slots without a party fall back
// to `placeholder` so templates can render an underline.
export function buildRoleLegacy(
  singular: string,
  plural: string,
  arr: PartyLike[],
  primary: PartyLike | undefined,
  placeholder = PARTY_DEFAULT_PLACEHOLDER,
): Record<string, string> {
  const out: Record<string, string> = {};
  out[`${plural}_count`] = String(arr.length);
  out[`${plural}_primary_name`] = primary?.name || placeholder;
  out[`${plural}_names_list`] =
    arr.map((p) => p.name || placeholder).join("; ") || placeholder;
  out[`${plural}_documents_list`] =
    arr.map((p) => p.document || placeholder).join("; ") || placeholder;

  const fields: Array<"name" | "document" | "email" | "phone"> = [
    "name",
    "document",
    "email",
    "phone",
  ];
  for (let i = 0; i < MAX_PARTIES_PER_ROLE; i++) {
    const p = arr[i];
    const suffix = i === 0 ? "" : `_${i + 1}`;
    for (const f of fields) {
      out[`${singular}${suffix}_${f}`] = (p?.[f] as string | undefined) || placeholder;
    }
  }
  return out;
}
