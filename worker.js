/* brauc.online Worker: lapas statiskos failus Cloudflare atdod pats (wrangler.toml [assets]);
   šeit nonāk tikai /api/* (run_worker_first) un pieprasījumi, kuriem faila nav. Loģika — api.js. */
import { handle } from './api.js';

export default { fetch: handle };
