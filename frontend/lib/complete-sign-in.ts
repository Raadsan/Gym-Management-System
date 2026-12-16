import { authClient } from "@/lib/auth-client";
import { saveSession } from "@/lib/auth-session";

type SignInResponse = {
  user?: {
    id: string;
    name: string;
    email: string;
    roleId?: string;
    status?: string;
  };
  token?: string;
};

export async function completeSignIn(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const result = await authClient.signIn.email({
    email: normalizedEmail,
    password,
  });
  if (result.error) {
    throw new Error(result.error.message || "Invalid email or password");
  }

  // Prefer sign-in payload (includes roleId); fall back to get-session.
  const signedIn = result.data as SignInResponse | null;
  let user = signedIn?.user;

  if (!user?.roleId) {
    const session = await authClient.getSession();
    user = session.data?.user;
  }

  if (!user?.id || !user.roleId) {
    await authClient.signOut();
    throw new Error("This account is not allowed to sign in");
  }

  if (user.status && user.status !== "ACTIVE") {
    await authClient.signOut();
    throw new Error("This account is inactive");
  }

  saveSession({
    id: user.id,
    fullName: user.name,
    email: user.email,
    roleId: user.roleId,
    roleName: "",
  });
}
