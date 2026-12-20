import { handleMT5 } from '../server/handlers.mjs';

export default async function handler(req, res) {
  return handleMT5(req, res);
}
