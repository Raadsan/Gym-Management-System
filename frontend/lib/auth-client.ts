type AuthResult<T> = {
  data: T | null;
  error: { message?: string; code?: string } | null;
};

function parseAuthBody<T>(text: string): (T & { message?: string; code?: string }) | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T & { message?: string; code?: string };
  } catch {
    return null;
  }
}

async function authRequest<T>(path: string, init?: RequestInit): Promise<AuthResult<T>> {
  try {
    const response = await fetch(path, {
      credentials: "include",
      ...init,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    const text = await response.text();
    const body = parseAuthBody<T>(text);

    if (!response.ok) {
      return {
        data: null,
        error: {
          message:
            (body && "message" in body && body.message) ||
            (text && !text.startsWith("{")
              ? text.slice(0, 120)
              : "Request failed"),
          code: body && "code" in body ? body.code : undefined,
        },
      };
    }

    return { data: body as T | null, error: null };
  } catch (error) {
    return {
      data: null,
      error: {
        message: error instanceof Error ? error.message : "Network error",
      },
    };
  }
}

export const authClient = {
  signIn: {
    email: (body: { email: string; password: string }) =>
      authRequest("/api/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
  getSession: () =>
    authRequest<{
      user: { id: string; name: string; email: string; roleId?: string; status?: string };
      session: { id: string };
    } | null>("/api/auth/get-session"),
  signOut: () => authRequest("/api/auth/sign-out", { method: "POST" }),
};
