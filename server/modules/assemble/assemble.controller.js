// Assemble module: requests in, JSON out. The rules live in the service.
import { json } from "../../http.js";
import * as service from "./assemble.service.js";

// GET /api/instruments/:instrument/assembly
export async function steps({ env, params }) {
  return json(await service.getAssembly(env.DB, params.instrument), { minutes: 5 });
}
