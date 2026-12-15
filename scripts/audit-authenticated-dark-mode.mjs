import "dotenv/config";
import { config } from "dotenv";
import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import axe from "axe-core";

// Explicit opt-in is required because the configured Supabase project may be remote.
// Creates uniquely named temporary accounts and a test party, then removes them.
// No email is sent. Use only with explicit authorization for the configured project.
config({ path: ".env.local", quiet: true });
if (process.env.A11Y_E2E_ALLOW_TEMP_ACCOUNTS !== "1") {
  throw new Error("Set A11Y_E2E_ALLOW_TEMP_ACCOUNTS=1 to authorize temporary remote test accounts.");
}
const base = new URL(process.env.A11Y_E2E_BASE_URL || "http://localhost:3107");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Use a local application URL.");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !publicKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase configuration is missing.");
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const roles = [
  { key: "administrator", account: "admin", paths: ["/", "/inventory", "/receiving", "/outgoing", "/approvals", "/reports", "/documents", "/enrollment", "/billing-pricing", "/settings/general", "/settings/team", "/settings/security", "/profile"] },
  { key: "supervisor", account: "supervisor", paths: ["/", "/inventory", "/receiving", "/outgoing", "/approvals", "/reports", "/documents", "/profile"] },
  { key: "warehouse_staff", account: "floor", paths: ["/", "/receiving", "/inventory", "/outgoing", "/profile"] },
  { key: "party_user", account: "party", paths: ["/portal", "/portal/inventory", "/portal/orders", "/portal/documents", "/portal/notifications", "/profile"] },
];
const selected = process.env.A11Y_E2E_ROLE ? roles.filter((r) => r.key === process.env.A11Y_E2E_ROLE) : roles;
if (!selected.length) throw new Error("Unknown audit role.");
const quick = process.env.A11Y_E2E_QUICK === "1";
const results = [];
const outputName = process.env.A11Y_E2E_OUTPUT || "authenticated-dark-mode";
if (!/^[a-z0-9-]+$/.test(outputName)) throw new Error("Invalid audit output name.");
await mkdir("test-results", { recursive: true });
await writeFile(`test-results/${outputName}-progress.jsonl`, "");
const createdUsers = [];
let partyId;
const runId = randomUUID().slice(0, 12);
const password = randomBytes(36).toString("base64url") + "aA1!";
const safePath = (value) => value.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "[record]");
async function cleanup() {
  const failures = [];
  for (const id of createdUsers) {
    const profile = await admin.from("user_profiles").delete().eq("id", id);
    if (profile.error) failures.push(`profile ${id}: ${profile.error.code}`);
    const user = await admin.auth.admin.deleteUser(id);
    if (user.error) failures.push(`auth user ${id}: ${user.error.status}`);
  }
  if (partyId) {
    const party = await admin.from("parties").delete().eq("id", partyId);
    if (party.error) failures.push(`test party ${partyId}: ${party.error.code}`);
  }
  if (failures.length) {
    console.error("Cleanup requires attention:", failures.join("; "));
    process.exitCode = 1;
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    cleanup().finally(() => process.exit(1));
  });
}
const browser = await chromium.launch();
try {
  const { data: catalog, error: catalogError } = await admin.from("roles").select("id,key").eq("is_active", true);
  if (catalogError || selected.some((r) => !catalog?.some((c) => c.key === r.key))) {
    throw new Error("Required active roles are unavailable.");
  }
  if (selected.some((r) => r.key === "party_user")) {
    const party = await admin.from("parties").insert({
      code: `A11Y-${runId}`, name: `Temporary accessibility test ${runId}`,
    }).select("id").single();
    if (party.error) throw new Error(`Could not create isolated test party: ${party.error.code}`);
    partyId = party.data.id;
  }
  for (const role of selected) {
    const email = `a11y-${role.account}-${runId}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw new Error(`Could not create temporary ${role.key} account.`);
    const user = created.data.user;
    createdUsers.push(user.id);
    const profile = await admin.from("user_profiles").insert({
      id: user.id, display_name: `Accessibility test ${role.key}`, status: "active", activated_at: new Date().toISOString(),
    });
    if (profile.error) throw new Error(`Could not create test profile: ${profile.error.code}`);
    const grant = await admin.from("user_roles").insert({
      user_id: user.id, role_id: catalog.find((c) => c.key === role.key).id,
      grant_reason: `Authorized temporary accessibility audit ${runId}`,
    });
    if (grant.error) throw new Error(`Could not grant test role: ${grant.error.code}`);
    if (role.key === "party_user") {
      const scope = await admin.from("user_party_scopes").insert({
        user_id: user.id, party_id: partyId, grant_reason: `Temporary accessibility audit ${runId}`,
      });
      if (scope.error) throw new Error(`Could not scope test party: ${scope.error.code}`);
    }
    const jar = new Map();
    const auth = createServerClient(url, publicKey, { cookies: {
      getAll: () => [...jar.values()],
      setAll: (cookies) => cookies.forEach((cookie) => jar.set(cookie.name, cookie)),
    } });
    const { error: verifyError } = await auth.auth.signInWithPassword({ email, password });
    if (verifyError) throw new Error(`Could not verify audit session for ${role.key}.`);
    const context = await browser.newContext();
    try {
      await context.addCookies([...jar.values()].map((c) => ({
        name: c.name, value: c.value, url: base.origin, httpOnly: Boolean(c.options?.httpOnly),
        sameSite: "Lax",
      })));
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      const paths = (quick ? role.paths.slice(0, 2) : [...role.paths])
        .filter((path) => !process.env.A11Y_E2E_PATH || path === process.env.A11Y_E2E_PATH)
        .sort((a, b) => Number(a === role.paths[0]) - Number(b === role.paths[0]));
      for (const pathname of paths) {
        const viewports = quick ? [1280] : [1280, 375, 430];
        let routeError;
        let loadingStage = "navigation";
        try {
          await page.setViewportSize({ width: 1280, height: 850 });
          const response = await page.goto(new URL(pathname, base).href, { waitUntil: "commit", timeout: 30000 });
          if (!response?.ok()) throw new Error(`HTTP ${response?.status() ?? "unavailable"}`);
          if (new URL(page.url()).pathname !== pathname) throw new Error("Route redirected");
          loadingStage = "page root";
          await page.locator('main [data-ui="page-root"]').waitFor({ state: "visible", timeout: 30000 });
          loadingStage = "page content";
          await page.waitForFunction(() => (document.querySelector('main [data-ui="page-root"]')?.innerText.trim().length ?? 0) > 30, undefined, { timeout: 30000 });
          // Streamed pages can briefly render a loading state inside the shell.
          await page.locator("main h1").first().waitFor({ state: "visible", timeout: 45000 }).catch(() => {});
          await page.waitForTimeout(1000);
          if (new URL(page.url()).pathname !== pathname) throw new Error("Route redirected");
          await page.addScriptTag({ content: axe.source });
          if (!quick) {
            const links = await page.locator("main a[href]").evaluateAll((anchors) =>
              anchors.map((a) => a.getAttribute("href")).filter(Boolean));
            for (const pattern of [
              /^\/receiving\/[0-9a-f-]{36}(?:\/receive)?$/i,
              /^\/pick-lists\/[0-9a-f-]{36}\/(?:pick|dispatch)$/i,
              /^\/transfers\/[0-9a-f-]{36}\/(?:execute|inspect)$/i,
              /^\/approvals\/[0-9a-f-]{36}$/i,
            ]) {
              const match = links.find((href) => pattern.test(href));
              if (match && !paths.includes(match)) paths.push(match);
            }
          }
        } catch (error) {
          routeError = error instanceof Error && /^(HTTP \d+|Route redirected)$/.test(error.message)
            ? error.message
            : `${loadingStage} failed (${error instanceof Error ? error.name : "unknown"})`;
          if (process.env.A11Y_E2E_DEBUG === "1") console.log("Loading diagnostics", await page.evaluate(() => ({
            path: location.pathname, title: document.title, root: !!document.querySelector('main [data-ui="page-root"]'),
            heading: document.querySelector("h1")?.textContent?.slice(0, 100), error: !!document.querySelector("nextjs-portal"),
          })).catch(() => null));
        }
        for (const width of viewports) {
          const appearances = width === 1280 && pathname === role.paths[0] ? ["dark", "light", "contrast"] : ["dark"];
          for (const appearance of appearances) {
            const result = { role: role.key, path: safePath(pathname), width, appearance, violations: [] };
            results.push(result);
            if (routeError) {
              result.error = routeError;
              console.log(`${role.key} ${safePath(pathname)} ${width} ${appearance}: ${routeError}`);
              await appendFile("test-results/authenticated-dark-mode-progress.jsonl", JSON.stringify(result) + "\n");
              continue;
            }
            try {
              await page.setViewportSize({ width, height: 850 });
              await page.emulateMedia({ colorScheme: appearance === "light" ? "light" : "dark", contrast: appearance === "contrast" ? "more" : "no-preference" });
              await page.evaluate((mode) => {
                document.documentElement.dataset.theme = mode === "light" ? "light" : "dark";
                document.documentElement.dataset.highContrast = String(mode === "contrast");
              }, appearance);
              await page.evaluate((debug) => { window.__auditDebug = debug; }, process.env.A11Y_E2E_DEBUG === "1");
              await page.waitForTimeout(500);
              const scan = await page.evaluate(async () => {
                const { violations } = await Promise.race([window.axe.run(
                  { exclude: [["nextjs-portal"]] }, {
                  iframes: false,
                  runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
                }), new Promise((_, reject) => setTimeout(() => reject(new Error("Scan timed out")), 45000))]);
                return violations.map(({ id, impact, nodes }) => ({
                  id, impact, count: nodes.length,
                  targets: nodes.slice(0, 20).map((node) => ({
                    selector: node.target.map(String).join(" ").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "[id]")
                      .replace(/\[(?:title|aria-label|href)="[^"]*"\]/g, "[label]"),
                    contrast: node.any.find((check) => check.id === "color-contrast")?.data,
                    ...(window.__auditDebug ? { ancestry: (() => {
                      let element = document.querySelector(node.target[0]);
                      const chain = [];
                      for (let i = 0; element && i < 8; i++, element = element.parentElement) {
                        const style = getComputedStyle(element);
                        chain.push([element.tagName, String(element.className).slice(0, 160), style.backgroundColor, style.color]);
                      }
                      return chain;
                    })() } : {}),
                  })),
                }));
              });
              result.violations = scan;
              const loading = await page.getByLabel("Loading your workspace").isVisible();
              if (loading) result.error = "Workspace loading state did not resolve";
              if (!loading && !await page.locator("main h1").count()) {
                if (process.env.A11Y_E2E_DEBUG === "1") console.log("Heading diagnostic", await page.evaluate(() => ({
                  mainText: document.querySelector("main")?.innerText.slice(0, 180),
                  headings: [...document.querySelectorAll("main h2")].slice(0, 3).map((h) => h.textContent),
                })));
                result.violations.push({ id: "missing-page-heading", impact: "moderate", count: 1, targets: [] });
              }
              result.horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
              if (result.horizontalOverflow) result.overflowElements = await page.evaluate(() =>
                [...document.querySelectorAll("body *")].filter((el) => {
                  const rect = el.getBoundingClientRect();
                  return rect.right > innerWidth + 2 && rect.width > 0 && !el.closest('[role="region"], [aria-hidden="true"]');
                }).slice(0, 12).map((el) => [el.tagName, String(el.className).slice(0, 140)]));
              if (result.horizontalOverflow && process.env.A11Y_E2E_DEBUG === "1") {
                console.log("Overflow diagnostics", await page.evaluate(() => ({
                  width: innerWidth, html: document.documentElement.scrollWidth, body: document.body.scrollWidth,
                  elements: [...document.querySelectorAll("body *")].filter((el) => {
                    const r = el.getBoundingClientRect();
                    if (!r.width || r.right <= innerWidth + 2 || el.closest('[aria-hidden="true"], .sr-only')) return false;
                    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
                      if (getComputedStyle(parent).overflowX !== "visible" && parent.getBoundingClientRect().right <= innerWidth + 1) return false;
                    }
                    return true;
                  }).slice(0, 20).map((el) => [el.tagName, String(el.className).slice(0, 150), Math.round(el.getBoundingClientRect().right)]),
                })));
              }
            } catch (error) {
              result.error = error instanceof Error && error.name === "TimeoutError" ? "Route or heading timed out" : "Browser scan failed";
            }
            await appendFile(`test-results/${outputName}-progress.jsonl`, JSON.stringify(result) + "\n");
            console.log(`${role.key} ${safePath(pathname)} ${width} ${appearance}: ${result.error || result.violations.length + " rule violations"}`);
          }
        }
      }
    } finally {
      await context.close();
      await auth.auth.signOut({ scope: "local" });
    }
  }
} finally {
  await browser.close();
  await cleanup();
  await mkdir("test-results", { recursive: true });
  await writeFile(`test-results/${outputName}-audit.json`, JSON.stringify(results, null, 2));
}
if (results.some((r) => r.error || r.horizontalOverflow || r.violations.length)) process.exitCode = 1;
