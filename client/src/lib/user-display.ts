/**
 * Shared helpers for presenting user and branch data in the UI.
 *
 * Branch display helpers understand both the current schema keys
 * (`name`, `addressLine`) and the legacy keys (`Name`, `address`) that
 * still exist in dev data until the branch migration runs
 * (docs/database-design.md §11.2.1).
 */

export interface PublicBranch {
  id?: string;
  _id?: string;
  branchCode: string;
  name?: string;
  /** Legacy key still present in dev data until the branch migration runs. */
  Name?: string;
  area?: string;
  district?: string;
  addressLine?: string;
  /** Legacy key still present in dev data until the branch migration runs. */
  address?: string;
  phone?: string;
  /**
   * Branch status (`ACTIVE` | `INACTIVE`); always present — Mongoose applies
   * the schema default when hydrating pre-existing documents. Only `ACTIVE`
   * branches may be selected for quotes/bookings (database-design §5.2).
   */
  status?: string;
}

export const branchDisplayName = (branch: PublicBranch): string =>
  branch.name?.trim() || branch.Name?.trim() || branch.branchCode;

export const branchDisplayAddress = (branch: PublicBranch): string | null => {
  const line = branch.addressLine?.trim() || branch.address?.trim();
  const place = [branch.area, branch.district].filter(Boolean).join(", ");
  if (line && place) return `${line} — ${place}`;
  return line || place || null;
};

/** First name for welcome copy ("Welcome back, Rafi"). */
export const firstName = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts[0] ?? name.trim();
};

/** Avatar initials ("Rahim Uddin" → "RU"). */
export const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};
