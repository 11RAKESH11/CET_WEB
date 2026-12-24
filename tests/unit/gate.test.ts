import { expect, it } from "vitest";
import { Gate } from "@/lib/gate";

const never = new AbortController().signal;
const held = () => { let open = () => {}; const until = new Promise<void>((r) => { open = r; }); return { until, open }; };

it("lets a few in, keeps the order, and gives the place on even after a failure", async () => {
  const gate = new Gate(1, 1000), first = held(), order: number[] = [];
  const a = gate.pass(never, async () => { await first.until; order.push(1); throw new Error("broke"); });
  const b = gate.pass(never, async () => { order.push(2); });
  const c = gate.pass(never, async () => { order.push(3); return "done"; });
  await Promise.resolve();
  expect(order).toEqual([]);
  first.open();
  await expect(a).rejects.toThrow("broke");
  await b;
  expect(await c).toBe("done");
  expect(order).toEqual([1, 2, 3]);
});

it("does no work for someone who left or waited too long", async () => {
  const gate = new Gate(1, 30), first = held(), gone = new AbortController();
  let worked = 0;
  const work = async () => ++worked;
  const a = gate.pass(never, () => first.until);
  const left = gate.pass(gone.signal, work);
  const late = gate.pass(never, work);
  gone.abort();
  expect(await left).toBeUndefined();
  expect(await late).toBeUndefined();
  first.open();
  await a;
  expect(worked).toBe(0);
  expect(await gate.pass(never, work)).toBe(1);
});
