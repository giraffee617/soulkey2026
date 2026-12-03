// The rules for Assemble mode (small for now): one step per group, in build order.
// Taking the instrument apart is the same list, read backwards.
import { isId } from "../../rules.js";
import { requireInstrument } from "../instruments/instruments.service.js";
import * as repository from "./assemble.repository.js";

export async function getAssembly(db, instrumentId) {
  await requireInstrument(db, instrumentId);
  const rows = (await repository.findBuildOrder(db, instrumentId)).filter((row) => isId(row.part_id) && isId(row.group_id));
  const steps = [];
  for (const row of rows) {
    const last = steps.at(-1);
    if (last?.group === row.group_id) last.parts.push(row.part_id);
    else steps.push({ step: steps.length + 1, group: row.group_id, parts: [row.part_id] });
  }
  return { steps };
}
