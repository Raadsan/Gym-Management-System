export type Gender = "MALE" | "FEMALE";
export type RecordStatus = "ACTIVE" | "INACTIVE";
export type MembershipStatus =
  | "PENDING"
  | "ACTIVE"
  | "EXPIRED"
  | "SUSPENDED"
  | "CANCELLED";
export type DiscountType = "FIXED" | "PERCENTAGE";
export type PaymentMethod = "CASH" | "EVC" | "ZAAD" | "BANK" | "OTHER";
export type PaymentStatus = "UNPAID" | "PARTIAL" | "PAID";
export type WeekDay =
  | "MONDAY"
  | "TUESDAY"
  | "WEDNESDAY"
  | "THURSDAY"
  | "FRIDAY"
  | "SATURDAY"
  | "SUNDAY";

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiMessage = { ok: true; message: string };
export type ApiError = {
  ok: false;
  message: string;
  details?: unknown;
  error?: string;
};

export interface TrainingType {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftDay {
  id: string;
  shiftId: string;
  day: WeekDay;
}

export interface Shift {
  id: string;
  name: string;
  gender: Gender;
  startTime: string;
  endTime: string;
  description?: string | null;
  status: RecordStatus;
  workingDays?: ShiftDay[];
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPlan {
  id: string;
  name: string;
  description?: string | null;
  durationType: string;
  status: RecordStatus;
  prices?: MembershipPlanPrice[];
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPlanPrice {
  id: string;
  planId: string;
  trainingTypeId: string;
  monthlyPrice: string;
  plan?: MembershipPlan;
  trainingType?: TrainingType;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPriceHistory {
  id: string;
  planPriceId: string;
  oldPrice: string;
  newPrice: string;
  reason?: string | null;
  changedBy?: string | null;
  changedAt: string;
  planPrice?: MembershipPlanPrice;
}

export interface Member {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  email?: string | null;
  gender: Gender;
  branchId: string;
  dateOfBirth?: string | null;
  address?: string | null;
  profilePhoto?: string | null;
  branch?: Pick<Branch, "id" | "branchCode" | "branchName" | "city" | "status">;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPayment {
  id: string;
  membershipId: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paymentDate: string;
  referenceNumber?: string | null;
  notes?: string | null;
  createdAt: string;
}

export type BiometricEnrollmentStatus = "ENROLLED" | "NOT_ENROLLED";
export type BiometricAuthorizationStatus = "ENABLED" | "DISABLED";
/** Canonical API/UI biometric display — only these two values. */
export type BiometricDisplayStatus = "ENROLLED" | "DISABLED";

export type BiometricDeviceTemplateState =
  | "UNKNOWN"
  | "ON_DEVICE"
  | "REMOVED";

export interface MembershipBoardRow {
  id: string;
  membershipNumber?: string | null;
  memberId: string;
  memberCode?: string;
  fullName?: string;
  phone?: string;
  gender?: Gender;
  branchId?: string;
  branchName?: string;
  planId: string;
  planName?: string;
  trainingTypeId: string;
  trainingTypeName?: string;
  shiftId: string;
  shiftName?: string;
  durationMonths: number;
  monthlyPrice: string;
  subtotal: string;
  discountAmount: string;
  totalAmount: string;
  startDate: string;
  expiryDate: string;
  status: MembershipStatus;
  paidAmount?: number;
  remainingBalance?: number;
  paymentStatus?: PaymentStatus;
  enrollmentStatus?: BiometricEnrollmentStatus;
  authorizationStatus?: BiometricAuthorizationStatus;
  biometricStatus?: BiometricDisplayStatus;
  restoreRequiredUntilVerified?: boolean;
  deviceTemplateState?: BiometricDeviceTemplateState | string | null;
  /** Backend enrollment affordance — do not re-derive on the client. */
  canEnrollFingerprint?: boolean;
  enrollmentBlockReason?: string | null;
  member?: Member;
  plan?: MembershipPlan;
  trainingType?: TrainingType;
  shift?: Shift;
  payments?: MembershipPayment[];
  renewals?: MembershipRenewal[];
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  id: string;
  membershipNumber?: string | null;
  memberId: string;
  planId: string;
  planPriceId: string;
  trainingTypeId: string;
  shiftId: string;
  durationMonths: number;
  monthlyPrice: string;
  subtotal: string;
  discountType?: DiscountType | null;
  discountValue?: string | null;
  discountAmount: string;
  discountReason?: string | null;
  totalAmount: string;
  startDate: string;
  expiryDate: string;
  activatedAt?: string | null;
  status: MembershipStatus;
  member?: Member;
  plan?: MembershipPlan;
  planPrice?: MembershipPlanPrice;
  trainingType?: TrainingType;
  shift?: Shift;
  payments?: MembershipPayment[];
  renewals?: MembershipRenewal[];
  paidAmount?: number;
  remainingBalance?: number;
  paymentStatus?: PaymentStatus;
  enrollmentStatus?: BiometricEnrollmentStatus;
  authorizationStatus?: BiometricAuthorizationStatus;
  biometricStatus?: BiometricDisplayStatus;
  restoreRequiredUntilVerified?: boolean;
  deviceTemplateState?: BiometricDeviceTemplateState | string | null;
  canEnrollFingerprint?: boolean;
  enrollmentBlockReason?: string | null;
  /** Present on renew response when a RENEW_RESTORE job was enqueued. */
  biometricRestore?: {
    enqueued: boolean;
    jobCount: number;
    jobIds?: string[];
    mode?: string | null;
    reason?: string | null;
  };
  memberCode?: string;
  fullName?: string;
  phone?: string;
  gender?: Gender;
  branchId?: string;
  branchName?: string;
  planName?: string;
  trainingTypeName?: string;
  shiftName?: string;
  membershipHistory?: MembershipBoardRow[];
  createdAt: string;
  updatedAt: string;
}

export interface MembershipStats {
  totalMembers: number;
  activeMemberships: number;
  expiredMemberships: number;
  expiringSoon: number;
  todayRegistrations: number;
}

export interface RegisterMembershipInput {
  member: {
    fullName: string;
    phone: string;
    gender: Gender;
    branchId: string;
  };
  membership: {
    planId: string;
    trainingTypeId: string;
    shiftId: string;
    durationMonths: number;
    startDate: string;
    discountType?: DiscountType;
    discountValue?: number | string;
    discountReason?: string;
  };
  payment?: {
    amountPaid: number | string;
    paymentMethod?: PaymentMethod;
    paymentDate?: string;
    referenceNumber?: string;
    notes?: string;
  };
}

export interface MembershipRenewal {
  id: string;
  membershipId: string;
  renewalNumber: number;
  durationMonths: number;
  monthlyPrice: string;
  subtotal: string;
  discountType?: DiscountType | null;
  discountValue?: string | null;
  discountAmount: string;
  discountReason?: string | null;
  totalAmount: string;
  startDate: string;
  expiryDate: string;
  renewedAt: string;
  createdAt: string;
}

export interface TrainerStats {
  total: number;
  active: number;
  inactive: number;
  male: number;
  female: number;
}

export interface TrainerListMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type EmployeePosition =
  | "RECEPTIONIST"
  | "CLEANER"
  | "SECURITY"
  | "ACCOUNTANT"
  | "MANAGER"
  | "OTHER";

export interface EmployeeStats {
  total: number;
  active: number;
  inactive: number;
  male: number;
  female: number;
}

export interface EmployeeListMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface BranchStats {
  total: number;
  active: number;
  inactive: number;
}

export interface BranchListMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface BranchDetailStats {
  totalMembers: number;
  activeMemberships: number;
  totalTrainers: number;
  totalEmployees: number;
  todayAttendance: number;
  todayPayments: number;
  linked: boolean;
}

export interface BranchManager {
  id: string;
  fullName: string;
  email: string;
  status: RecordStatus;
  roleId: string;
}

export interface Branch {
  id: string;
  branchCode: string;
  branchName: string;
  phone: string;
  email?: string | null;
  address: string;
  city: string;
  managerId?: string | null;
  openingDate: string;
  status: RecordStatus;
  description?: string | null;
  manager?: BranchManager | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeSalaryHistory {
  id: string;
  employeeId: string;
  previousSalary: string;
  newSalary: string;
  effectiveDate: string;
  notes?: string | null;
  createdAt: string;
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string;
  gender: Gender;
  address?: string | null;
  position: EmployeePosition;
  hireDate: string;
  branchId: string;
  salary: string;
  salaryEffectiveDate: string;
  status: RecordStatus;
  shiftIds: string[];
  shifts?: Shift[];
  branch?: Pick<Branch, "id" | "branchCode" | "branchName" | "city" | "status">;
  salaryHistory?: EmployeeSalaryHistory[];
  createdAt: string;
  updatedAt: string;
}

export interface Role {
  id: string;
  name: string;
  description?: string | null;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  _count?: { users: number; rolePermissions: number };
}

export interface GymUser {
  id: string;
  fullName: string;
  username?: string | null;
  email: string;
  roleId: string;
  status: RecordStatus;
  biometricStatus?: "ENROLLED" | "DISABLED" | "NOT_ENROLLED";
  canEnrollFingerprint?: boolean;
  role?: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface GymMenu {
  id: string;
  title: string;
  url?: string | null;
  icon?: string | null;
  order: number;
  parentId?: string | null;
  parent?: { id: string; title: string } | null;
  children?: GymMenu[];
  _count?: { children: number };
  createdAt: string;
  updatedAt: string;
}

export interface RolePermissionRow {
  id: string;
  roleId: string;
  menuId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  menu?: {
    id: string;
    title: string;
    url?: string | null;
    parentId?: string | null;
    order: number;
  };
}

export interface PermissionSummary {
  roleId: string;
  name: string;
  description?: string | null;
  status: RecordStatus;
  userCount: number;
  viewCount: number;
  createCount: number;
  editCount: number;
  deleteCount: number;
}

export interface RoleListMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Trainer {
  id: string;
  trainerCode: string;
  fullName: string;
  phone: string;
  gender: Gender;
  trainingTypeId: string;
  branchId: string;
  shiftIds: string[];
  salary: string;
  status: RecordStatus;
  /** ENROLLED = on device + enabled; DISABLED = enrolled but off device / inactive; NOT_ENROLLED */
  biometricStatus?: "ENROLLED" | "DISABLED" | "NOT_ENROLLED";
  canEnrollFingerprint?: boolean;
  enrollmentStatus?: "ENROLLED" | "NOT_ENROLLED";
  authorizationStatus?: "ENABLED" | "DISABLED" | null;
  deviceTemplateState?: "ON_DEVICE" | "REMOVED" | "UNKNOWN" | null;
  trainingType?: TrainingType;
  branch?: Pick<Branch, "id" | "branchCode" | "branchName" | "city" | "status">;
  shifts?: Shift[];
  createdAt: string;
  updatedAt: string;
}