import {CanActivate, ExecutionContext, Injectable, Logger, UnauthorizedException} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const ISSUER = process.env.KEYCLOAK_ISSUER ?? 'http://localhost:8080/realms/tpma';
const JWKS = createRemoteJWKSet(new URL(`${ISSUER}/protocol/openid-connect/certs`));

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = GqlExecutionContext.create(context).getContext().req;
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();
    try {
      const { payload } = await jwtVerify(header.slice(7), JWKS, {
        issuer: ISSUER,
        audience: 'tpma-api',
      });
      if (typeof payload.sub !== 'string' || !payload.sub) {
        throw new Error('token has no sub claim');
      }
      req.user = payload;
      return true;
    } catch (e) {
      this.logger.debug(`JWT rejected: ${(e as Error).message}`);
      throw new UnauthorizedException();
    }
  }
}
