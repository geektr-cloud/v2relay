import type { PasskeyRegistrationMetadata } from "@acrux/auth";
import type { ManagementApiTokenSecret, ManagementApiTokenStatus } from "@server/core/management-token";

export type { ManagementApiTokenSecret, ManagementApiTokenStatus };

export type PasskeyMetadata = PasskeyRegistrationMetadata;

export interface PasskeyProvider {
  name: string;
  icon: string | null;
  icon_dark: string | null;
}

export interface PasskeyCredential {
  id: string;
  public_key: string;
  createdAt: string;
  name: string | null;
  metadata: PasskeyMetadata | null;
  provider: PasskeyProvider | null;
}

export interface PasskeyList {
  items: PasskeyCredential[];
}
