import { describe, expect, it } from "vitest";
import { readAddress } from "./addressQuery";

describe("addresses typed the local way", () => {
  it("keeps the landmark and the way the client places themselves", () => {
    expect(readAddress("En face de la pharmacie du Centre, Akwa")).toEqual({ core: "pharmacie du centre akwa", relation: "En face de", changed: true });
    expect(readAddress("derrière total bonamoussadi")).toMatchObject({ core: "total bonamoussadi", relation: "Derrière" });
    expect(readAddress("juste à côté du marché Mboppi")).toMatchObject({ core: "marche mboppi", relation: "À côté de" });
    expect(readAddress("je suis vers l'entrée de l'université de Yaoundé")).toMatchObject({ core: "universite de yaounde", relation: "Entrée de" });
  });

  it("spells out short forms and leaves plain names alone", () => {
    expect(readAddress("carref Ndokoti").core).toBe("carrefour ndokoti");
    expect(readAddress("Rd pt Deido").core).toBe("rond-point deido");
    expect(readAddress("hosto Laquintinie").core).toBe("hopital laquintinie");
    expect(readAddress("Akwa")).toEqual({ core: "akwa", relation: null, changed: false });
    expect(readAddress("Hôtel La Falaise")).toMatchObject({ core: "hotel la falaise", relation: null });
  });

  it("does not cut a name that starts like a direction word", () => {
    expect(readAddress("Avenue de Gaulle").core).toBe("avenue de gaulle");
    expect(readAddress("Marché Central").core).toBe("marche central");
  });
});
