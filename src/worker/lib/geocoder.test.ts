import { describe, expect, it } from "vitest";
import { mapGeoapify } from "./geocoder";

describe("mapGeoapify", () => {
  it("reads name, district, area, city and position", () => {
    const out = mapGeoapify({
      results: [
        { name: "Hôpital Laquintinie", suburb: "Akwa", county: "Douala Ier", city: "Douala", lat: 4.0469, lon: 9.6995, result_type: "amenity", place_id: "abc" },
        { address_line1: "Rue Joss", city: "Douala", lat: "4.05", lon: "9.69", result_type: "street" },
        { name: "Sans position" },
      ],
    });
    expect(out).toEqual([
      { id: "geoapify:abc", source: "provider", name: "Hôpital Laquintinie", district: "Akwa", area: "Douala Ier", city: "Douala", kind: "etablissement", lat: 4.0469, lng: 9.6995 },
      { id: "geoapify:4.050000,9.690000", source: "provider", name: "Rue Joss", district: null, area: null, city: "Douala", kind: "rue", lat: 4.05, lng: 9.69 },
    ]);
  });

  it("accepts the geojson form", () => {
    const out = mapGeoapify({ features: [{ properties: { name: "Marché Central", city: "Douala", lat: 4.05, lon: 9.7, result_type: "amenity" } }] });
    expect(out[0].name).toBe("Marché Central");
  });
});
