import { sql } from "drizzle-orm";
import { ApiError } from "./http";
import type { Executor } from "./wallet";

/**
 * Commercial launch, country by country and city by city.
 * A city takes orders (service requests, deliveries, rides) only when the administration
 * has launched both the city and its country. Professionals and partners can still sign up
 * beforehand, so that the offer is ready on launch day.
 */
/** Refuses an order in a city that is not open yet (city and country both launched). */
export async function requireLaunchedCity(db: Executor, cityId: string) {
  const [row] = (await db.execute(sql`SELECT ci.active, ci.launched AND co.launched AS launched
    FROM cities ci JOIN countries co ON co.code = ci.country_code WHERE ci.id = ${cityId}`)) as unknown as { active: boolean; launched: boolean }[];
  if (!row || !row.active) throw new ApiError(422, "city_invalid");
  if (!row.launched) throw new ApiError(422, "city_not_launched");
}
