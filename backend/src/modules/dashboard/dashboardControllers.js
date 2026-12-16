import { serialize } from "../../utils/serialize.js";
import { getDashboardOverview } from "./dashboardService.js";

export async function dashboardOverview(req, res) {
  const { from, to } = req.validated.query;
  const data = await getDashboardOverview({ from, to });
  res.json({ ok: true, data: serialize(data) });
}
