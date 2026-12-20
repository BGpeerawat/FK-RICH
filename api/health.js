import { handleHealth } from '../server/handlers.mjs';

export default async function handler(req, res) {
  return handleHealth(req, res);
}
