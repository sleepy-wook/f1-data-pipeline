// Sprite stacks: a thing cut into flat layers that are drawn one pixel above each other.
// The car comes from a generated 3D model (car48.json, palette indices); scenery is built here in code.

import car48 from "./car48.json";

export type Stack = HTMLCanvasElement[];

function stackOf(w: number, h: number, n: number, paint: (g: CanvasRenderingContext2D, z: number) => void): Stack {
  return Array.from({ length: n }, (_, z) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    paint(canvas.getContext("2d")!, z);
    return canvas;
  });
}

function shade(hex: string, k: number): string {
  const part = (i: number) =>
    Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))
      .toString(16)
      .padStart(2, "0");
  return `#${part(0)}${part(2)}${part(4)}`;
}

export const CAR = { length: car48.l, width: car48.w, layers: car48.h };

/** The car in one team's colour (hex without #). Palette: 1 body, 2 wings, 3 helmet, 4 tyres, 5 metal. */
export function carStack(teamColour: string): Stack {
  const layers = car48.layers as number[][][];
  return stackOf(car48.l, car48.w, car48.h, (g, z) => {
    const k = 0.72 + (0.28 * z) / (car48.h - 1); // lower layers a little darker
    const colour = [
      "",
      shade(teamColour, k),
      shade(teamColour, k * 0.55),
      shade("fff3c4", k),
      shade("2e2e33", k),
      shade("9a9aa0", k),
    ];
    layers[z]!.forEach((row, y) =>
      row.forEach((v, x) => {
        if (!v) return;
        g.fillStyle = colour[v]!;
        g.fillRect(x, y, 1, 1);
      }),
    );
  });
}

function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const CROWD = ["#e8554d", "#f2c14e", "#4d9de0", "#f4f1e6", "#7bc67b", "#e27ad0", "#f08a3c", "#3b3f4a"];

export type Scenery = { stand: Stack; pit: Stack; trees: Stack[]; grass: HTMLCanvasElement };

/** Built once. The bottom edge of the stand and the pit building (largest y) faces the track. */
export function makeScenery(): Scenery {
  const rnd = random(11);
  const stand = stackOf(128, 40, 18, (g, z) => {
    if (z < 15) {
      // fifteen steps, each two rows further back, people on the exposed step
      const front = 39 - z * 2;
      g.fillStyle = z % 2 ? "#8d919b" : "#9a9ea8";
      g.fillRect(0, 0, 128, front + 1);
      for (let x = 1; x < 127; x++)
        for (let y = front - 1; y <= front; y++)
          if (rnd() < 0.8) {
            g.fillStyle = CROWD[Math.floor(rnd() * CROWD.length)]!;
            g.fillRect(x, y, 1, 1);
          }
      g.fillStyle = "#6d717a";
      g.fillRect(0, 0, 1, front + 1);
      g.fillRect(127, 0, 1, front + 1);
      for (let x = 31; x < 127; x += 32) g.fillRect(x, 0, 2, front + 1); // stairways
    } else {
      // roof over the back rows
      g.fillStyle = z === 17 ? "#f4f1e6" : "#c9ccd2";
      g.fillRect(0, 0, 128, 14);
      if (z === 17) {
        g.fillStyle = "#d8362f";
        g.fillRect(0, 12, 128, 2);
      }
    }
  });
  const pit = stackOf(220, 30, 10, (g, z) => {
    g.fillStyle = z === 9 ? "#dfe2e8" : "#b9bdc6";
    g.fillRect(0, 0, 220, 30);
    if (z < 6) {
      g.fillStyle = "#2b2d33"; // garage doors
      for (let x = 4; x < 212; x += 18) g.fillRect(x, 27, 14, 3);
    }
    if (z === 9) {
      g.fillStyle = "#8d919b";
      for (let x = 9; x < 220; x += 18) g.fillRect(x, 3, 1, 21);
      g.fillStyle = "#d8362f";
      g.fillRect(0, 27, 220, 3);
    }
  });
  const greens = ["#2f6b3a", "#387a41", "#43894a", "#4f9853"];
  const radius = [0, 0, 0, 0, 8, 11, 13, 14, 14, 13, 12, 10.5, 9, 7, 5, 3];
  const trees = [0, 1, 2].map((v) =>
    stackOf(30, 30, 16, (g, z) => {
      if (z < 4) {
        g.fillStyle = "#6b4a2f";
        g.fillRect(13, 13, 4, 4);
        return;
      }
      const r = radius[z]! * (0.8 + v * 0.1);
      for (let x = 0; x < 30; x++)
        for (let y = 0; y < 30; y++)
          if ((x - 14.5) ** 2 + (y - 14.5) ** 2 <= r * r) {
            g.fillStyle = greens[Math.min(3, Math.floor((z - 4) / 4) + ((x * 7 + y * 13 + v) % 3 ? 0 : 1))]!;
            g.fillRect(x, y, 1, 1);
          }
    }),
  );
  const grass = document.createElement("canvas");
  grass.width = grass.height = 32;
  const g = grass.getContext("2d")!;
  g.fillStyle = "#5d9454";
  g.fillRect(0, 0, 32, 32);
  const tuft = random(7);
  for (let n = 0; n < 70; n++) {
    g.fillStyle = ["#548a4c", "#69a25e", "#4f8348"][n % 3]!;
    g.fillRect(Math.floor(tuft() * 32), Math.floor(tuft() * 32), n % 5 ? 1 : 2, 1 + (n % 2));
  }
  return { stand, pit, trees, grass };
}
