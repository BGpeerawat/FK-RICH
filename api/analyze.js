import { handleAnalyze } from '../server/handlers.mjs';

export default async function handler(req, res) {
  return handleAnalyze(req, res);
}
