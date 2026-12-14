import { sql } from "drizzle-orm";
import type { Executor } from "./wallet";

/**
 * The vehicle categories of NOHIVO RIDE ("moto" carries one passenger, "moto_duo" two). "car" is an ordinary car and "van" a light pickup (camionnette),
 * as before NOHIVO RIDE, so existing tariffs and rides keep their meaning.
 */
export const VEHICLE_CATEGORIES = ["moto", "moto_duo", "tricycle", "car", "sedan", "suv", "minibus", "panel_van", "van", "truck"] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

/** Categories that may carry passengers (NOHIVO GO). Every category may deliver (NOHIVO FLASH). */
export const GO_CATEGORIES: readonly VehicleCategory[] = ["moto", "moto_duo", "car", "sedan", "suv", "minibus"];

/** Most passengers a GO ride may carry, by category. */
export const MAX_PASSENGERS: Partial<Record<VehicleCategory, number>> = { moto: 1, moto_duo: 2, car: 4, sedan: 4, suv: 6, minibus: 15 };

export const canCarryPassengers = (category: string) => (GO_CATEGORIES as readonly string[]).includes(category);

/** Documents that belong to one vehicle rather than to the driver. */
export const VEHICLE_DOC_KINDS = ["vehicle_registration", "insurance", "technical_inspection", "vehicle_photo"] as const;

/** Documents a new vehicle needs before it can be sent for checking, and approved before it can be validated. */
export const VEHICLE_REQUIRED_DOCS = ["vehicle_registration", "insurance", "vehicle_photo"] as const;

/** Most vehicles one driver can keep at the same time (withdrawn ones excepted). */
export const MAX_VEHICLES = 10;

export interface VehicleRow {
  id: string;
  courierId: string;
  category: VehicleCategory;
  label: string;
  plate: string;
  status: "draft" | "pending" | "approved" | "rejected" | "withdrawn";
}

/** Columns of a vehicle as the API returns them. Needs the alias v (courier_vehicles). */
export const vehicleColumns = sql`v.id, v.courier_id AS "courierId", v.category, v.brand, v.model, v.color, v.year, v.label, v.plate,
  v.seats, v.capacity_kg AS "capacityKg", v.status, v.review_note AS "reviewNote", v.submitted_at AS "submittedAt",
  v.reviewed_at AS "reviewedAt", v.created_at AS "createdAt"`;

/** Makes a vehicle the one in use: its details are copied onto the driver profile, which dispatch and subscriptions read. */
export async function useVehicle(db: Executor, courierId: string, vehicle: { id: string; category: string; label: string; plate: string }) {
  await db.execute(sql`UPDATE couriers SET active_vehicle_id = ${vehicle.id}, vehicle_type = ${vehicle.category}::vehicle_type,
      vehicle_label = ${vehicle.label}, plate = ${vehicle.plate}, updated_at = now()
    WHERE id = ${courierId}`);
}

/** Kinds of required vehicle document that are missing (not sent, or only rejected copies) for a vehicle. */
export async function missingVehicleDocs(db: Executor, vehicleId: string, onlyApproved = false): Promise<string[]> {
  const rows = (await db.execute(sql`SELECT DISTINCT kind FROM courier_documents WHERE vehicle_id = ${vehicleId}
      AND ${onlyApproved ? sql`status = 'approved' AND (expires_at IS NULL OR expires_at >= current_date)` : sql`status <> 'rejected'`}`)) as unknown as {
    kind: string;
  }[];
  const have = new Set(rows.map((r) => r.kind));
  return VEHICLE_REQUIRED_DOCS.filter((k) => !have.has(k));
}
