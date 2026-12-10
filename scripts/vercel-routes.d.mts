/** One entry of the route table in Vercel's Build Output format. */
export interface VercelRoute {
  handle?: 'filesystem' | 'hit';
  src?: string;
  dest?: string;
  headers?: Record<string, string>;
  continue?: boolean;
  important?: boolean;
}

export const routes: VercelRoute[];
