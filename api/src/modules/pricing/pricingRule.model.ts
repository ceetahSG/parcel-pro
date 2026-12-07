import mongoose, { Schema } from 'mongoose';
import { integerValidator } from '../../utils/validation.js';
import type { IPricingRule } from './pricingRule.interface.js';

const pricingRuleSchema = new Schema<IPricingRule>(
  {
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: integerValidator('version must be an integer.'),
    },
    dhakaBaseFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('dhakaBaseFeePoisha must be an integer number of poisha.'),
    },
    outsideBaseFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('outsideBaseFeePoisha must be an integer number of poisha.'),
    },
    extraKgFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('extraKgFeePoisha must be an integer number of poisha.'),
    },
    freeWeightKg: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('freeWeightKg must be an integer number of kilograms.'),
    },
    maxWeightGrams: {
      type: Number,
      required: true,
      min: 1,
      validate: integerValidator('maxWeightGrams must be an integer number of grams.'),
    },
    dhakaDistrict: {
      type: String,
      required: true,
      default: 'Dhaka',
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    effectiveFrom: {
      type: Date,
      required: true,
    },
    active: {
      type: Boolean,
      required: true,
    },
    createdByUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    // docs/database-design.md §5.7 lists createdAt only; activation is an
    // explicit service action, so no updatedAt column is added.
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      versionKey: false,
      transform: (_doc, ret) => {
        const { _id, ...rest } = ret;
        return { id: String(_id), ...rest };
      },
    },
  },
);

// docs/database-design.md §5.7 / §7: unique version, exactly one active rule.
pricingRuleSchema.index({ version: 1 }, { unique: true });
pricingRuleSchema.index(
  { active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);
pricingRuleSchema.index({ effectiveFrom: -1 });

export const PricingRule = mongoose.model<IPricingRule>(
  'PricingRule',
  pricingRuleSchema,
  'pricing_rules',
);
