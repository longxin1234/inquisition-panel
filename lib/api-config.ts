// Browser requests stay same-origin so Pages can proxy them through the Next
// route handlers. Server-side handlers use the origin over HTTP and preserve
// the API Host header; this avoids the intermittent EdgeOne 522 and the old
// self-signed certificate on the origin IP address.
// Use the reachable 114 origin domain; its /panel-api/ path proxies to the
// unchanged backend service while avoiding the intermittently timing-out API CDN.
const SERVER_API_BASE_URL =
  process.env.INTERNAL_API_BASE_URL || "https://komari.102818.xyz/panel-api";
const SERVER_API_HOST = process.env.INTERNAL_API_HOST || "komari.102818.xyz";
const API_BASE_URL =
  typeof window === "undefined"
    ? SERVER_API_BASE_URL
    : "/api";

export type AuthUserType = "user" | "admin" | "prouser";

interface ApiResponse<T> {
  code: number;
  msg: string;
  data: T;
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly payload: unknown
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function getApiRequestError(error: unknown) {
  if (error instanceof ApiRequestError) {
    return {
      status: error.status,
      payload: { code: error.status, msg: error.message, data: null },
    };
  }

  const message = error instanceof Error ? error.message : "API 请求失败";
  return {
    status: 502,
    payload: { code: 502, msg: message, data: null },
  };
}

/**
 * 检查存储的token是否有效
 * @param token 从localStorage获取的token字符串
 * @returns boolean token是否有效
 */
export function isTokenValid(token: string | null): boolean {
  if (!token) {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return false;
  }

  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp !== "number" || payload.exp > Date.now() / 1000;
  } catch {
    return false;
  }
}

export function getStoredUserType(): AuthUserType | null {
  if (typeof window === "undefined") {
    return null;
  }
  const userType = localStorage.getItem("userType");
  return userType === "user" || userType === "admin" || userType === "prouser" ? userType : null;
}

export function getCookieToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  const tokenCookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith("token="));

  return tokenCookie ? decodeURIComponent(tokenCookie.slice(6)) : null;
}

export function clearStoredAuth() {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.removeItem("token");
  localStorage.removeItem("adminToken");
  localStorage.removeItem("userType");
  document.cookie = "token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

/**
 * 从localStorage获取token
 * 优先获取"token"，如果不存在则尝试"adminToken"
 * @returns string | null
 */
export function getStoredToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return localStorage.getItem("token") || localStorage.getItem("adminToken");
}

/**
 * 通用API请求函数
 * @param endpoint API的路径，例如 "/userLogin"
 * @param options fetch请求的选项
 * @returns Promise<ApiResponse<T>>
 */
export async function apiRequest<T>(
  endpoint: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  const url = `${API_BASE_URL}${endpoint}`;
  try {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...(typeof window === "undefined" ? { Host: SERVER_API_HOST } : {}),
        ...options?.headers,
      },
    });
    const data = await response.json();
    if (!response.ok) {
      throw new ApiRequestError(
        data.msg || `HTTP error! status: ${response.status}`,
        response.status,
        data
      );
    }
    return data;
  } catch (error: any) {
    if (error instanceof ApiRequestError) {
      throw error;
    }
    throw new Error(`API请求失败: ${error.message || "未知错误"}`);
  }
}

/**
 * 带有认证头的API请求函数
 * @param endpoint API的路径
 * @param token 认证token
 * @param options fetch请求的选项
 * @returns Promise<ApiResponse<T>>
 */
export async function apiRequestWithAuth<T>(
  endpoint: string,
  token: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  try {
    return await apiRequest<T>(endpoint, {
      ...options,
      headers: {
        ...options?.headers,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (error) {
    if (
      typeof window !== "undefined" &&
      token &&
      error instanceof ApiRequestError &&
      error.status === 401
    ) {
      clearStoredAuth();
      if (window.location.pathname !== "/") {
        window.location.assign("/");
      }
    }
    throw error;
  }
}
