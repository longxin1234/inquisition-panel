import { apiRequest, getApiRequestError } from "@/lib/api-config"

export const dynamic = "force-dynamic"

// Only panel endpoints absent from the older explicit route handlers.
const endpoints: Record<string, string> = {
  showTaskBoard: "GET",
  showAccountCooldown: "GET",
  showLoadedDevice: "GET",
  showInventoryDevice: "GET",
  showScheduledTaskList: "GET",
  getAdminNoticeConfig: "GET",
  checkCDKByType: "GET",
  checkCDKByTag: "GET",
  getProUserInventoryCdk: "GET",
  showLog: "GET",
  searchLog: "GET",
  showMyLog: "GET",
  clearAccountCooldown: "POST",
  setAccountCooldownUntil: "POST",
  retryUrgentTask: "POST",
  cancelUrgentTask: "POST",
  addDevice: "POST",
  updateDevice: "POST",
  updateMyAccount: "POST",
  freezeMyAccount: "POST",
  unfreezeMyAccount: "POST",
  useCDK: "POST",
  updateAccountAndPassword: "POST",
  createProUser: "POST",
  updateProUser: "POST",
  createCDK: "POST",
  createCdkByProUser: "POST",
  renewSubUserDaily: "POST",
  activateSubUserCdk: "POST",
  createSubUserByProUser: "POST",
  setSubUser: "POST",
  forceSubUserStop: "POST",
  forceSubUserFight: "POST",
  updateProUserPassword: "POST",
  setAdminNoticeConfig: "POST",
  sendAdminSummaryNow: "POST",
}

const jsonError = (status: number) => Response.json(
  { code: status, msg: `HTTP error! status: ${status}`, data: null },
  { status, headers: { "Cache-Control": "no-store" } },
)

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  if (path.length !== 1 || !Object.hasOwn(endpoints, path[0])) return jsonError(404)
  if (request.method !== endpoints[path[0]]) return jsonError(405)

  const authorization = request.headers.get("Authorization")
  if (!authorization?.startsWith("Bearer ")) return jsonError(401)

  try {
    const result = await apiRequest(`/${path[0]}${new URL(request.url).search}`, {
      method: request.method,
      headers: { Authorization: authorization },
      body: request.method === "GET" ? undefined : await request.text(),
    })
    return Response.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const apiError = getApiRequestError(error)
    return Response.json(apiError.payload, {
      status: apiError.status,
      headers: { "Cache-Control": "no-store" },
    })
  }
}

export { proxy as GET, proxy as POST }
