export type GymSessionUser = {
  id: string;
  fullName: string;
  email: string;
  roleId: string;
  roleName: string;
};

const USER_KEY = "gymUser";
const LAST_EMAIL_KEY = "gymLastLoginEmail";

export function getSessionUser(): GymSessionUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GymSessionUser;
  } catch {
    return null;
  }
}

export function getLastLoginEmail(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(LAST_EMAIL_KEY)?.trim() ?? "";
}

export function saveLastLoginEmail(email: string) {
  if (typeof window === "undefined") return;
  const value = email.trim().toLowerCase();
  if (!value) return;
  localStorage.setItem(LAST_EMAIL_KEY, value);
}

export function saveSession(user: GymSessionUser) {
  localStorage.removeItem("accessToken");
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  saveLastLoginEmail(user.email);
}

export function clearSession() {
  localStorage.removeItem("accessToken");
  localStorage.removeItem(USER_KEY);
}
