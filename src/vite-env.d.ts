/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHAT_ENABLED?: string;
  readonly VITE_CHAT_TITLE?: string;
  readonly VITE_CHAT_WELCOME?: string;
  readonly VITE_CHAT_INPUT_PLACEHOLDER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
