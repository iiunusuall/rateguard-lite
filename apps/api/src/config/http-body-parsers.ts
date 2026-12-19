import {
  json,
  raw,
  text,
  urlencoded,
  type Request,
  type RequestHandler,
} from 'express';

type MiddlewareApp = {
  use: (handler: RequestHandler) => unknown;
};

function requestPath(req: Request): string {
  const rawPath = req.path || req.originalUrl || req.url || '';
  return rawPath.split('?')[0] ?? '';
}

/** Gateway proxy routes must keep the original request bytes. */
export function isGatewayRequestPath(path: string): boolean {
  return path === '/v1/gateway' || path.startsWith('/v1/gateway/');
}

function skipGateway(parser: RequestHandler): RequestHandler {
  return (req, res, next) => {
    if (isGatewayRequestPath(requestPath(req))) {
      next();
      return;
    }
    parser(req, res, next);
  };
}

/**
 * Management APIs keep JSON / urlencoded / text parsing.
 * Gateway routes capture the raw body so Content-Type and bytes can be forwarded unchanged.
 */
export function configureHttpBodyParsers(
  app: MiddlewareApp,
  maxBodyBytes: number,
): void {
  const gatewayRaw = raw({ type: () => true, limit: maxBodyBytes });

  app.use((req, res, next) => {
    if (isGatewayRequestPath(requestPath(req))) {
      gatewayRaw(req, res, next);
      return;
    }
    next();
  });

  app.use(skipGateway(json({ limit: maxBodyBytes })));
  app.use(skipGateway(urlencoded({ extended: true, limit: maxBodyBytes })));
  app.use(skipGateway(text({ limit: maxBodyBytes })));
  app.use(
    skipGateway(
      raw({
        type: ['application/octet-stream', 'application/*+octet-stream'],
        limit: maxBodyBytes,
      }),
    ),
  );
}
