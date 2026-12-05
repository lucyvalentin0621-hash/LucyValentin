import { handleRecognize } from "../lib/api.js";

export default async function handler(req, res) {
  return handleRecognize(req, res);
}
