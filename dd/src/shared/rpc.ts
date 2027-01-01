// The typed RPC between DD's Bun process and its views. Types only.
import type { RPCSchema } from "electrobun/view";

export interface GameEntry {
  id: string;
  name: string;
  sub?: string;
  icon?: string;
  /** Path on codemonkey.games, or a full URL. */
  url: string;
  shelf?: string;
}

export type DdRPC = {
  bun: RPCSchema<{
    requests: {
      /** The core as the Bun process loaded it, plus a self-test. */
      coreInfo: {
        params: {};
        response: { version: number; bpmSelfTest: number; platform: string };
      };
      /** Open a codemonkey.games page (a game, a tool) in its own window. */
      openPage: { params: { url: string; title: string }; response: { ok: boolean } };
      /** eShop web games and which are installed. */
      listGames: { params: {}; response: { installed: string[] } };
      /** Download and unpack one; resolves when it's playable offline. */
      installGame: { params: { id: string }; response: { ok: boolean; error?: string } };
      removeGame: { params: { id: string }; response: { ok: boolean } };
      /** Open an installed game from this computer in its own window. */
      playGame: { params: { id: string }; response: { ok: boolean; error?: string } };
      getSettings: { params: {}; response: { favorites: string[] } };
      setFavorites: { params: { favorites: string[] }; response: { favorites: string[] } };
    };
    messages: {
      /** The view mounted and reached the core; DD_SMOKE runs wait for it. */
      viewReady: { core: number; tools: number; games: number; shelf: number };
    };
  }>;
  webview: RPCSchema<{
    requests: {};
    messages: {};
  }>;
};
