import { handleSearch } from '../server/handlers.mjs';

export default async function handler(req, res) {
  return handleSearch(req, res);
}
