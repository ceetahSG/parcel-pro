import { AppError } from "../../utils/errors.js";
import type { IBranch } from "./branch.interface.js";
import { Branch } from "./branch.model.js";

const getAllBranches = async () => {
  return Branch.find().sort({ name: 1 });
};

const createBranch = async (payload: IBranch) => {
  console.log("Creating branch with payload:", payload);
  const branchCode =
    typeof payload.branchCode === "string"
      ? payload.branchCode.trim().toUpperCase()
      : "";

  if (!branchCode) {
    throw new AppError(400, "VALIDATION_ERROR", "Branch code is required.", [
      { field: "branchCode", message: "Branch code is required." },
    ]);
  }

  const existingBranch = await Branch.exists({ branchCode });

  if (existingBranch) {
    throw new AppError(
      409,
      "CONFLICT",
      "A branch with this code already exists.",
    );
  }

  return Branch.create({ ...payload, branchCode });
};

const getBranchByCode = async (branchCode: string) => {
  const code = branchCode.trim().toUpperCase();

  if (!code) {
    throw new AppError(400, "VALIDATION_ERROR", "Branch code is required.", [
      { field: "branchCode", message: "Branch code is required." },
    ]);
  }

  const branch = await Branch.findOne({ branchCode: code });

  if (!branch) {
    throw new AppError(404, "NOT_FOUND", "Branch not found.");
  }

  return branch;
};

export const branchService = {
  getAllBranches,
  createBranch,
  getBranchByCode,
};
