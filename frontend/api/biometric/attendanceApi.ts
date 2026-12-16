export type AttendanceDecision = "ALLOWED" | "DENIED";

export type AttendanceScan = {
  id: string;
  deviceId: string;
  memberId: string | null;
  deviceUserId: string;
  scannedAt: string;
  decision: AttendanceDecision;
  attendanceCreated: boolean;
  denialReason: string | null;
  rawPayload: string | null;
  createdAt: string;
  member?: {
    memberCode: string;
    fullName: string;
    phone: string;
    gender?: string;
    branch?: { branchName: string };
  } | null;
  device: {
    id: string;
    name: string;
    serialNumber: string;
    ipAddress: string | null;
    port: number;
    branch?: { id: string; branchName: string };
  };
  membership?: {
    status: string;
    startDate: string;
    expiryDate: string;
    totalAmount: string | number;
    payments?: { amount: string | number }[];
    plan?: { name: string };
  } | null;
};

export type DailyAttendance = {
  id: string;
  attendanceDate: string;
  firstScanAt: string;
  member: {
    memberCode: string;
    fullName: string;
    phone: string;
    branch?: { branchName: string };
  };
  membership?: { status: string; plan?: { name: string } };
  device: { name: string };
};

export type AttendanceStats = {
  date: string;
  totalScans: number;
  allowedScans: number;
  deniedScans: number;
  membersAttended: number;
  dailyAttendance: number;
  paymentIncomplete: number;
  expiredMembership: number;
};

export type SyncDeviceStatus = {
  id: string;
  name: string;
  status: string;
  connectionStatus: string;
  branch?: { branchName: string };
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastSeenAt?: string | null;
  lastSyncRetrieved: number;
  lastSyncProcessed: number;
  lastSyncDuplicates: number;
  lastSyncAllowed: number;
  lastSyncDenied: number;
  lastSuccessfulSyncAt: string | null;
};

export type SyncSummary = {
  deviceId: string;
  deviceName?: string;
  retrieved?: number;
  processed?: number;
  duplicates?: number;
  allowed?: number;
  denied?: number;
  errors?: number;
  error?: string | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
    ...init,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok === false) throw new Error(body?.message || "Request failed");
  return body.data as T;
}

function queryString(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== "" && value != null) query.set(key, String(value));
  }
  return query.toString();
}

export const attendanceApi = {
  statistics: (branchId?: string) =>
    request<AttendanceStats>(`/api/biometric/attendance/statistics${branchId ? `?branchId=${branchId}` : ""}`),
  list: async (params: Record<string, string | number | undefined>) => {
    const response = await fetch(`/api/biometric/attendance?${queryString(params)}`, { credentials: "include" });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return { items: body.data as AttendanceScan[], meta: body.meta as { total: number } };
  },
  daily: async (params: Record<string, string | number | undefined>) => {
    const response = await fetch(`/api/biometric/attendance/daily?${queryString(params)}`, { credentials: "include" });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return { items: body.data as DailyAttendance[], meta: body.meta as { total: number; date: string } };
  },
  get: (id: string) => request<AttendanceScan>(`/api/biometric/attendance/${id}`),
  syncStatus: () => request<SyncDeviceStatus[]>("/api/biometric/attendance/sync-status"),
  sync: (deviceId: string) =>
    request<SyncSummary>("/api/biometric/attendance/sync", {
      method: "POST",
      body: JSON.stringify({ deviceId }),
    }),
  dailyReport: (params: Record<string, string | number | undefined>) =>
    request<DailyReport>(`/api/biometric/attendance/reports/daily?${queryString(params)}`),
  weeklyReport: (params: Record<string, string | number | undefined>) =>
    request<WeeklyReport>(`/api/biometric/attendance/reports/weekly?${queryString(params)}`),
  monthlyReport: (params: Record<string, string | number | undefined>) =>
    request<MonthlyReport>(`/api/biometric/attendance/reports/monthly?${queryString(params)}`),
};

export type ReportRow = {
  memberCode: string;
  fullName: string;
  branch: string;
  device: string;
  firstScanAt: string;
  attendanceDate: string;
  membership: string | null;
  membershipStatus: string | null;
};

export type DayTotal = {
  date: string;
  uniqueMembers: number;
  allowedScans: number;
  deniedScans: number;
  totalScans: number;
};

export type DailyReport = {
  date: string;
  timeZone: string;
  uniqueMembers: number;
  allowedScans: number;
  deniedScans: number;
  totalScans: number;
  rows: ReportRow[];
};

export type WeeklyReport = {
  dateFrom: string;
  dateTo: string;
  uniqueMembers: number;
  allowedScans: number;
  deniedScans: number;
  totalScans: number;
  days: DayTotal[];
  rows: ReportRow[];
};

export type MonthlyReport = {
  year: number;
  month: number;
  dateFrom: string;
  dateTo: string;
  uniqueAttendance: number;
  uniqueMembers: number;
  allowedScans: number;
  deniedScans: number;
  totalScans: number;
  days: DayTotal[];
  byBranch: { label: string; uniqueMembers: number; allowedScans: number; deniedScans: number }[];
  byDevice: { label: string; uniqueMembers: number; allowedScans: number; deniedScans: number }[];
  frequentMembers: { memberCode: string; fullName: string; daysAttended: number }[];
};
