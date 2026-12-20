import { handleWatchlist } from '../server/handlers.mjs';

export default async function handler(req, res) {
  return handleWatchlist(req, res);
}
