/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCK_API?: string;
  readonly VITE_POSITION_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
