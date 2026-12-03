// The only file of this module that talks to D1. The build order is the group order, then the part order.

export async function findBuildOrder(db, instrumentId) {
  const { results } = await db.prepare(
    `SELECT parts.id AS part_id, parts.group_id
       FROM parts JOIN part_groups
         ON part_groups.instrument_id = parts.instrument_id AND part_groups.id = parts.group_id
      WHERE parts.instrument_id = ?
      ORDER BY part_groups.position, parts.position`,
  ).bind(instrumentId).all();
  return results;
}
