import type { NextFunction, Request, Response } from 'express';
import { JsonContentTypeMiddleware } from './json-content-type.middleware';
import { ApplicationError } from '../errors/application-error';

function mockReq(headers: Record<string, string | undefined>): Request {
  return { headers } as unknown as Request;
}

describe('JsonContentTypeMiddleware', () => {
  const middleware = new JsonContentTypeMiddleware().handler();
  const res = {} as Response;

  it('passes a request with no body', () => {
    const next = jest.fn() as unknown as NextFunction;
    middleware(mockReq({}), res, next);
    expect(next).toHaveBeenCalled();
  });

  it('passes a zero-length body', () => {
    const next = jest.fn() as unknown as NextFunction;
    middleware(mockReq({ 'content-length': '0' }), res, next);
    expect(next).toHaveBeenCalled();
  });

  it('passes application/json', () => {
    const next = jest.fn() as unknown as NextFunction;
    middleware(
      mockReq({ 'content-length': '10', 'content-type': 'application/json; charset=utf-8' }),
      res,
      next,
    );
    expect(next).toHaveBeenCalled();
  });

  it('passes application/*+json', () => {
    const next = jest.fn() as unknown as NextFunction;
    middleware(
      mockReq({ 'content-length': '10', 'content-type': 'application/merge-patch+json' }),
      res,
      next,
    );
    expect(next).toHaveBeenCalled();
  });

  it('rejects a non-json body with a validation error', () => {
    const next = jest.fn() as unknown as NextFunction;
    expect(() =>
      middleware(mockReq({ 'content-length': '10', 'content-type': 'text/plain' }), res, next),
    ).toThrow(ApplicationError);
    expect(next).not.toHaveBeenCalled();
  });
});
