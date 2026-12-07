import mongoose, { Schema } from 'mongoose';
import { BRANCH_STATUSES } from '../../constants/index.js';
import type { IBranch } from './branch.interface.js';

const branchSchema = new Schema<IBranch>(
  {
    branchCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 20,
      match: /^[A-Z0-9-]+$/,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    addressLine: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 300,
    },
    district: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    area: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      minlength: 11,
      maxlength: 20,
    },
    // docs/database-design.md §5.2: only ACTIVE branches are selectable for
    // quotes/bookings. Default keeps pre-existing documents (which predate
    // this field) readable as ACTIVE without a data migration; deactivation
    // is a soft, explicit write. Documented `{ status, division, district }`
    // index is not created because `division` does not exist on this model
    // yet (known gap, see docs/open-questions.md §12).
    status: {
      type: String,
      required: true,
      enum: Object.values(BRANCH_STATUSES),
      default: BRANCH_STATUSES.ACTIVE,
    },
  },
  {
    timestamps: true,
    toJSON: {
      versionKey: false,
      transform: (_doc, ret) => {
        const { _id, ...rest } = ret;
        return { id: String(_id), ...rest };
      },
    },
  },
);

// branchCode is the only business-unique field. District, area, address and
// phone are deliberately not unique (several branches can share them).
branchSchema.index({ district: 1, area: 1 });
branchSchema.index({ name: 'text', area: 'text', addressLine: 'text' });

export const Branch = mongoose.model<IBranch>('Branch', branchSchema);
