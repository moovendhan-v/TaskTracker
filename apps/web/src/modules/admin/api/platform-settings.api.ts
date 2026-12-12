import { PlatformSettingsDocument, UpdatePlatformSettingsDocument } from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export interface PlatformSetting {
  key: string;
  group: string;
  label: string;
  description: string;
  secret: boolean;
  source: string;
  isSet: boolean;
  value: string | null;
}

export interface PlatformSettingChange {
  key: string;
  value: string;
}

export const platformSettingsApi = {
  list: async (): Promise<PlatformSetting[]> => (await graphql(PlatformSettingsDocument, {})).platformSettings,
  update: async (entries: PlatformSettingChange[]): Promise<boolean> => (await graphql(UpdatePlatformSettingsDocument, { input: { entries } })).updatePlatformSettings,
};
