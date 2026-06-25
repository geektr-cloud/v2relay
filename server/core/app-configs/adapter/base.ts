export interface AppConfigAdapter {
  serialize(): Promise<string>;
  send(req?: Request): Promise<Response>;
}
