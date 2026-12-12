import { fullName, lastName } from "./DriverName";

test("a driver is shown by name: the family name OpenF1 writes in capitals, or the three letters when there is none", () => {
  expect(fullName("Lando NORRIS", "NOR")).toBe("Lando Norris");
  expect(lastName("Nyck DE VRIES", "DEV")).toBe("De Vries");
  expect(fullName("ZHOU Guanyu", "ZHO")).toBe("Zhou Guanyu");
  expect(lastName(null, "OCO")).toBe("OCO");
});
