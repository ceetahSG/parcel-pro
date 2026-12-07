import type { BranchStatus } from '../../constants/index.js';

export interface IBranch {
  branchCode: string;
  name: string;
  addressLine: string;
  district: string;
  area: string;
  phone: string;
  /**
   * Documented in database-design.md §5.2 (default ACTIVE). Only ACTIVE
   * branches are selectable for quotes/bookings; the auth middleware and
   * pricing service both reject anything else.
   */
  status: BranchStatus;
}
