declare module 'net-snmp' {
  export const Version1: number;
  export const Version2c: number;

  export interface Varbind {
    oid: string;
    type: number;
    value: Buffer | number | string | null | undefined;
  }

  export interface SessionOptions {
    port?: number;
    retries?: number;
    timeout?: number;
    version?: number;
    idBitsSize?: number;
  }

  export interface SnmpSession {
    subtree(
      oid: string,
      maxRepetitions: number,
      feedCallback: (varbinds: Varbind[]) => void,
      doneCallback: (error: Error | null) => void
    ): void;
    subtree(
      oid: string,
      feedCallback: (varbinds: Varbind[]) => void,
      doneCallback: (error: Error | null) => void
    ): void;
    get(
      oids: string[],
      callback: (error: Error | null, varbinds?: Varbind[]) => void
    ): void;
    close(): void;
  }

  export function createSession(
    target: string,
    community: string,
    options?: SessionOptions
  ): SnmpSession;

  export function isVarbindError(varbind: Varbind): boolean;
  export function varbindError(varbind: Varbind): string;
}
