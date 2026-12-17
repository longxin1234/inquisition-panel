import { type NextRequest, NextResponse } from "next/server"
import { apiRequestWithAuth, getApiRequestError } from "@/lib/api-config"

export async function GET(request: NextRequest) {
  try {
    const authorization = request.headers.get("Authorization")
    if (!authorization) {
      return NextResponse.json({ code: 401, msg: "未授权", data: null }, { status: 401 })
    }

    const token = authorization.replace("Bearer ", "")
    const result = await apiRequestWithAuth("/getDashboardOverview", token, { method: "GET" })
    return NextResponse.json(result)
  } catch (error) {
    const apiError = getApiRequestError(error)
    return NextResponse.json(apiError.payload, { status: apiError.status })
  }
}
