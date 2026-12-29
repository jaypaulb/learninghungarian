import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
  PUBLIC_AUDIO_BASE_URL: { public: true, schema: optional },
  PUBLIC_FEATURES: { public: true, schema: optional },
  PUBLIC_UMAMI_SITE_ID: { public: true, schema: optional },
  PUBLIC_UMAMI_URL: { public: true, schema: optional },
  IMPORT_DRAFTS: { schema: optional }
});
