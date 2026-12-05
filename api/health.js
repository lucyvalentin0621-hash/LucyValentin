import { handleHealth } from "../lib/api.js";

export default async function handler(req, res) {
  return handleHealth(req, res);
}
