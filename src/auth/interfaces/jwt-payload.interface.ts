export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export interface RefreshTokenPayload {
  sub: string;
  /** Unique token id, so two tokens issued in the same second still differ. */
  jti: string;
}
