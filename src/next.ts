import { handoffHandler, type FetchHandoffOptions } from './fetch.js';

export type NextHandoffOptions<User> = FetchHandoffOptions<User>;

export type RouteHandler = (request: Request) => Promise<Response>;

export interface HandoffRoute {
  GET: RouteHandler;
  HEAD: RouteHandler;
  POST: RouteHandler;
  PUT: RouteHandler;
  PATCH: RouteHandler;
  DELETE: RouteHandler;
  OPTIONS: RouteHandler;
}

export function handoffRoute<User>(options: NextHandoffOptions<User>): HandoffRoute {
  const handler = handoffHandler<User>(options);
  const route: RouteHandler = (request) => handler(request);
  return { GET: route, HEAD: route, POST: route, PUT: route, PATCH: route, DELETE: route, OPTIONS: route };
}
