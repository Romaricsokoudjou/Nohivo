import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

export class ApiError extends HTTPException {
  constructor(status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503, public code: string, message?: string) {
    super(status, { message: message ?? code });
  }
}

export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new HTTPException(422, {
      res: Response.json(
        { error: "validation_failed", issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        { status: 422 },
      ),
    });
  }
  return result.data;
}

export function parseQuery<T extends z.ZodType>(c: Context, schema: T): z.infer<T> {
  const result = schema.safeParse(c.req.query());
  if (!result.success) {
    throw new HTTPException(422, {
      res: Response.json(
        { error: "validation_failed", issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        { status: 422 },
      ),
    });
  }
  return result.data;
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150);
}
