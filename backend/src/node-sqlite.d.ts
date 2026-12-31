declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string, options?: any);
    exec(sql: string): void;
    prepare(sql: string): any;
    close(): void;
  }
}
