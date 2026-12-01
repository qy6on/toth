import { add, clamp } from "./math.ts";

export function run() {
  if (add(1, 2) !== 3) throw new Error("add");
  if (clamp(10, 0, 5) !== 5) throw new Error("clamp");
}
