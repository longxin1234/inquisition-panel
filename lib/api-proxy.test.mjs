import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

function loadModule(path, globals = {}) {
  const exports = {}
  const source = readFileSync(new URL(path, import.meta.url), "utf8")
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  runInNewContext(outputText, { exports, Response, Request, URL, process, ...globals })
  return exports
}

function loadProxy(fetch) {
  const api = loadModule("./api-config.ts", { fetch })
  return loadModule("../app/api/[...path]/route.ts", {
    require: (name) => {
      assert.equal(name, "@/lib/api-config")
      return api
    },
  })
}

function request(path, method = "GET", body) {
  return new Request(`https://panel.invalid/api/${path}`, {
    method,
    headers: { Authorization: "Bearer test-placeholder" },
    body,
  })
}

const context = (path) => ({ params: Promise.resolve({ path: path.split("/") }) })

test("missing task and cooldown routes forward auth and exact query to the fixed origin", async () => {
  const proxy = loadProxy(async (url, options) => {
    assert.match(url, /^https:\/\/102818.xyz\/panel-api\//)
    assert.equal(options.headers.Authorization, "Bearer test-placeholder")
    assert.equal(options.cache, "no-store")
    assert.equal(options.redirect, "manual")
    if (url.includes("Cooldown")) assert.ok(url.endsWith("?userId=26"))
    return Response.json({ code: 200, msg: "success", data: { total: 2 } })
  })
  for (const path of ["showTaskBoard", "showAccountCooldown?userId=26"]) {
    const result = await proxy.GET(request(path), context(path.split("?")[0]))
    assert.equal(result.status, 200)
    assert.equal((await result.json()).data.total, 2)
    assert.equal(result.headers.get("Cache-Control"), "no-store")
  }
})

test("mutation payload is forwarded once without replay", async () => {
  let calls = 0
  const body = JSON.stringify({ id: 26 })
  const proxy = loadProxy(async (_, options) => {
    calls++
    assert.equal(options.method, "POST")
    assert.equal(options.body, body)
    return Response.json({ code: 200, msg: "success", data: null })
  })
  assert.equal((await proxy.POST(request("retryUrgentTask", "POST", body), context("retryUrgentTask"))).status, 200)
  assert.equal(calls, 1)
})

test("unknown paths, nested paths, wrong methods and missing auth never call upstream", async () => {
  const proxy = loadProxy(() => { throw new Error("must not fetch") })
  for (const path of ["notAnEndpoint", "constructor", "showTaskBoard/extra"]) {
    assert.equal((await proxy.GET(request(path), context(path))).status, 404)
  }
  assert.equal((await proxy.POST(request("showTaskBoard", "POST"), context("showTaskBoard"))).status, 405)
  const anonymous = new Request("https://panel.invalid/api/showTaskBoard")
  assert.equal((await proxy.GET(anonymous, context("showTaskBoard"))).status, 401)
})

for (const [name, upstream, expected] of [
  ["empty 401", () => new Response(null, { status: 401 }), 401],
  ["HTML 404", () => new Response("<!DOCTYPE html><secret>", { status: 404 }), 404],
  ["HTML 200", () => new Response("<!DOCTYPE html><secret>"), 502],
  ["redirect", () => new Response(null, { status: 302, headers: { Location: "/" } }), 502],
  ["connection failure", () => { throw new Error("fetch failed") }, 502],
]) {
  test(`${name} returns a structured error without leaking HTML`, async () => {
    const proxy = loadProxy(upstream)
    const response = await proxy.GET(request("showTaskBoard"), context("showTaskBoard"))
    assert.equal(response.status, expected)
    const body = await response.text()
    assert.equal(JSON.parse(body).code, expected)
    assert.ok(!body.includes("<secret>"))
  })
}

test("all literal panel API endpoints have either an explicit handler or catch-all entry", () => {
  const route = readFileSync(new URL("../app/api/[...path]/route.ts", import.meta.url), "utf8")
  const explicit = new Set(readdirSync(new URL("../app/api/", import.meta.url)))
  const missing = new Set()
  for (const root of ["../app/admin/", "../app/user/", "../app/prouser/"]) {
    for (const name of readdirSync(new URL(root, import.meta.url), { recursive: true })) {
      if (!name.endsWith(".tsx")) continue
      const source = readFileSync(new URL(root + name.replaceAll("\\", "/"), import.meta.url), "utf8")
      for (const match of source.matchAll(/(?:apiRequest(?:WithAuth)?(?:<[^>\n]+>)?\(|endpoint\s*=\s*|let api = |\? |: )["`']\/(\w+)/g)) {
        const endpoint = match[1]
        if (!explicit.has(endpoint) && !route.includes(`  ${endpoint}:`)) missing.add(endpoint)
      }
    }
  }
  assert.deepEqual([...missing], [])
})
