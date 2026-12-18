import { ExecutionContext, Logger, UnauthorizedException } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

const JWKS = Symbol('jwks');

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => JWKS),
  jwtVerify: vi.fn(),
}));

type Req = { headers: { authorization?: string }; user?: unknown };

const ctx = {} as ExecutionContext;

function withRequest(req: Req) {
  vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req }),
  } as unknown as GqlExecutionContext);
}

async function loadGuard(issuer?: string) {
  vi.resetModules();
  if (issuer === undefined) delete process.env.KEYCLOAK_ISSUER;
  else process.env.KEYCLOAK_ISSUER = issuer;
  const jose = await import('jose');
  const { JwtAuthGuard } = await import('./jwt-auth.guard');
  return { guard: new JwtAuthGuard(), jose: vi.mocked(jose) };
}

describe('JwtAuthGuard', () => {
  const originalIssuer = process.env.KEYCLOAK_ISSUER;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalIssuer === undefined) delete process.env.KEYCLOAK_ISSUER;
    else process.env.KEYCLOAK_ISSUER = originalIssuer;
  });

  describe('JWKS setup', () => {
    it('defaults to the local Keycloak realm', async () => {
      const { jose } = await loadGuard();
      expect(jose.createRemoteJWKSet).toHaveBeenCalledWith(
        new URL('http://localhost:8080/realms/tpma/protocol/openid-connect/certs'),
      );
    });

    it('uses KEYCLOAK_ISSUER when set', async () => {
      const { jose } = await loadGuard('https://auth.example.com/realms/prod');
      expect(jose.createRemoteJWKSet).toHaveBeenCalledWith(
        new URL('https://auth.example.com/realms/prod/protocol/openid-connect/certs'),
      );
    });
  });

  describe('canActivate', () => {
    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['non-Bearer scheme', 'Basic dXNlcjpwYXNz'],
      ['lower-case bearer', 'bearer abc'],
      ['Bearer without a space', 'Bearerabc'],
    ])('rejects a %s Authorization header without verifying', async (_label, authorization) => {
      const { guard, jose } = await loadGuard();
      withRequest({ headers: { authorization } });
      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jose.jwtVerify).not.toHaveBeenCalled();
    });

    it('verifies the token against the issuer and audience and attaches the payload', async () => {
      const { guard, jose } = await loadGuard();
      const payload = { sub: 'user-1', realm_access: { roles: ['RESIDENT'] } };
      jose.jwtVerify.mockResolvedValue({ payload } as never);
      const req: Req = { headers: { authorization: 'Bearer the.jwt.token' } };
      withRequest(req);

      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(jose.jwtVerify).toHaveBeenCalledWith('the.jwt.token', JWKS, {
        issuer: 'http://localhost:8080/realms/tpma',
        audience: 'tpma-api',
      });
      expect(req.user).toBe(payload);
    });

    it('passes the configured issuer to jwtVerify', async () => {
      const issuer = 'https://auth.example.com/realms/prod';
      const { guard, jose } = await loadGuard(issuer);
      jose.jwtVerify.mockResolvedValue({ payload: { sub: 'user-1' } } as never);
      withRequest({ headers: { authorization: 'Bearer t' } });

      await guard.canActivate(ctx);
      expect(jose.jwtVerify).toHaveBeenCalledWith('t', JWKS, expect.objectContaining({ issuer }));
    });

    it.each([
      ['no sub claim', {}],
      ['an empty sub claim', { sub: '' }],
      ['a non-string sub claim', { sub: 42 }],
    ])('rejects a verified token with %s and leaves req.user unset', async (_label, payload) => {
      const { guard, jose } = await loadGuard();
      jose.jwtVerify.mockResolvedValue({ payload } as never);
      const req: Req = { headers: { authorization: 'Bearer t' } };
      withRequest(req);

      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(req.user).toBeUndefined();
      expect(Logger.prototype.debug).toHaveBeenCalledWith('JWT rejected: token has no sub claim');
    });

    it('throws Unauthorized, logs the reason and leaves req.user unset when verification fails', async () => {
      const { guard, jose } = await loadGuard();
      jose.jwtVerify.mockRejectedValue(new Error('"exp" claim timestamp check failed'));
      const req: Req = { headers: { authorization: 'Bearer expired' } };
      withRequest(req);

      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(req.user).toBeUndefined();
      expect(Logger.prototype.debug).toHaveBeenCalledWith(
        'JWT rejected: "exp" claim timestamp check failed',
      );
    });
  });
});
