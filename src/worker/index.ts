import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv, Env } from "./env";
import { createDb } from "./db/client";
import { ApiError } from "./lib/http";
import { sessionMiddleware } from "./lib/session";
import { refreshExchangeRates } from "./lib/rates";
import { authRoutes } from "./routes/auth";
import { referenceRoutes } from "./routes/reference";
import { myProRoutes, proRoutes } from "./routes/pros";
import { adminRoutes } from "./routes/admin";
import { meRoutes } from "./routes/me";

const api = new Hono<AppEnv>();

api.use(secureHeaders());

// One database client per request, closed once the response is sent.
api.use(async (c, next) => {
  const { db, client } = createDb(c.env.HYPERDRIVE.connectionString);
  c.set("db", db);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(client.end());
  }
});

// Reject cross-site state-changing requests made with the session cookie.
api.use(async (c, next) => {
  const method = c.req.method;
  if (method !== "GET" && method !== "HEAD" && !c.req.header("authorization")) {
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== new URL(c.req.url).host) {
      return c.json({ error: "forbidden_origin" }, 403);
    }
  }
  await next();
});

api.use(sessionMiddleware);

api.get("/health", (c) => c.json({ ok: true }));
api.route("/auth", authRoutes);
api.route("/ref", referenceRoutes);
api.route("/pros", proRoutes);
api.route("/me/pro", myProRoutes);
api.route("/me", meRoutes);
api.route("/admin", adminRoutes);

api.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: err.code }, err.status);
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.json({ error: "internal_error" }, 500);
});
api.notFound((c) => c.json({ error: "not_found" }, 404));

const app = new Hono<AppEnv>();
app.route("/api/v1", api);

// Public files (profile and portfolio photos). Private documents are never served here.
app.get("/files/public/*", async (c) => {
  const key = c.req.path.slice("/files/".length);
  if (key.includes("..")) return c.notFound();
  const object = await c.env.FILES.get(key);
  if (!object) return c.notFound();
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: object.httpEtag,
    },
  });
});

app.all("/files/*", (c) => c.notFound());

// Everything else is the web application.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    const { db, client } = createDb(env.HYPERDRIVE.connectionString);
    ctx.waitUntil(
      refreshExchangeRates(db)
        .catch((e) => console.error("exchange rates refresh failed", e))
        .finally(() => client.end()),
    );
  },
} satisfies ExportedHandler<Env>;
