import { z } from 'zod';

/**
 * GET /api/v1/public/track/:trackingId (docs/api-design.md §3.2/§5.20).
 *
 * Bounds only — the exact Tracking ID format is Q-25 (open), so the
 * authoritative format check lives in `normalizeTrackingId` next to the
 * stored-ID convention (uppercase, server-generated, no spaces). Keeping
 * the check after normalisation means `pp-xxxx` and ` PP-xxxx ` resolve
 * instead of failing on case or padding. `validate` parses but does not
 * reassign `req.params` (repo convention), so the controller re-normalises.
 */
export const publicTrackingParamSchema = z
  .object({
    trackingId: z.string().trim().min(1).max(80),
  })
  .strict();
