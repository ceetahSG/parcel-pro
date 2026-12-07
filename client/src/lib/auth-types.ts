export type UserRole = "CUSTOMER" | "OPERATOR" | "ADMIN";
export type AccountStatus = "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  phone: string | null;
  employeeId: string | null;
  branchId: string | null;
  accountStatus: AccountStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionMeta {
  id: string;
  expiresAt: string;
}

export interface AuthConfig {
  googleEnabled: boolean;
}

export const roleHomePath = (role: UserRole): string => {
  switch (role) {
    case "ADMIN":
      return "/admin";
    case "OPERATOR":
      return "/operator";
    case "CUSTOMER":
    default:
      return "/customer";
  }
};

export const roleLabel = (role: UserRole): string => {
  switch (role) {
    case "ADMIN":
      return "Admin";
    case "OPERATOR":
      return "Branch Operator";
    case "CUSTOMER":
      return "Customer";
  }
};
