import jwt, { TokenExpiredError, type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { UnauthorizedError } from '../utils/errors';
import { identityClaimsSchema, type AuthIdentity } from './auth.schema';

export interface AuthContext extends AuthIdentity {
  /** The full verified payload, for future use (roles, scopes…). */
  claims: JwtPayload;
}

export interface IssuedToken {
  token: string;
  token_type: 'Bearer';
  expires_in: number;
}

/**
 * Verifies (and, for testing, issues) JWTs. Only this file knows how tokens are signed, so moving
 * to RS256 or a JWKS endpoint later means replacing this implementation, nothing else.
 */
export interface TokenService {
  verify(token: string): AuthContext;
  issue(payload: Record<string, unknown>): IssuedToken;
}

export interface JwtTokenServiceOptions {
  secret: string;
  expiresInSeconds: number;
  issuer?: string;
  audience?: string;
}

export const JWT_ALGORITHM = 'HS256';

export function createJwtTokenService(options: JwtTokenServiceOptions): TokenService {
  const { secret, expiresInSeconds, issuer, audience } = options;

  return {
    verify(token) {
      let decoded: string | JwtPayload;
      try {
        decoded = jwt.verify(token, secret, { algorithms: [JWT_ALGORITHM], issuer, audience });
      } catch (error) {
        throw new UnauthorizedError(
          error instanceof TokenExpiredError ? 'Token has expired' : 'Invalid token',
        );
      }
      if (typeof decoded === 'string') throw new UnauthorizedError('Invalid token payload');

      const identity = identityClaimsSchema.safeParse(decoded);
      if (!identity.success) {
        throw new UnauthorizedError('Token must contain valid user_id and tenant_id claims');
      }
      return { ...identity.data, claims: decoded };
    },

    issue(payload) {
      const signOptions: SignOptions = { algorithm: JWT_ALGORITHM, expiresIn: expiresInSeconds };
      if (issuer) signOptions.issuer = issuer;
      if (audience) signOptions.audience = audience;
      return {
        token: jwt.sign(payload, secret, signOptions),
        token_type: 'Bearer',
        expires_in: expiresInSeconds,
      };
    },
  };
}
