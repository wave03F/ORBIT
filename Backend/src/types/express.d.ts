import type { RequestContext } from '../common/contracts/request-context';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      orbitContext?: RequestContext;
    }
  }
}

export {};
