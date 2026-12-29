// Tipos de `identity-server.mjs`, para usarlo desde los tests.
export declare const ISSUER: string;
export declare const ROLES: string[];
export declare const ORGANIZATIONS: string[];

export declare function startIdentity(port: number): Promise<{
  jwksUrl: string;
  sign(org: string, role: string): Promise<string>;
  close(): Promise<void>;
}>;
