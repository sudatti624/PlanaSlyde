import type { MessageKey } from "@/i18n/messages";

export interface Setup { hint: MessageKey; file: string; snippet: (url: string, token: string) => string }

const json = (value: unknown) => JSON.stringify(value, null, 2);
const entry = (url: string, token: string) => ({ url, headers: { Authorization: `Bearer ${token}` } });

/** Formats follow the documentation of each application, checked in December 2026. */
export const CLIENT_SETUPS: Record<string, Setup> = {
  "Claude Code": {
    hint: "mcpSetupClaude", file: "",
    snippet: (url, token) => `claude mcp add --transport http planaslyde ${url} --header "Authorization: Bearer ${token}"`,
  },
  Codex: {
    hint: "mcpSetupCodex", file: "~/.codex/config.toml",
    snippet: (url) => `[mcp_servers.planaslyde]\nurl = "${url}"\nbearer_token_env_var = "PLANASLYDE_TOKEN"`,
  },
  Cursor: { hint: "mcpSetupFile", file: "~/.cursor/mcp.json", snippet: (url, token) => json({ mcpServers: { planaslyde: entry(url, token) } }) },
  "VS Code": {
    hint: "mcpSetupVscode", file: ".vscode/mcp.json",
    snippet: (url, token) => json({ servers: { planaslyde: { type: "http", ...entry(url, token) } } }),
  },
};

export const OTHER_SETUP: Setup = { hint: "mcpSetupOther", file: "", snippet: (url, token) => `${url}\nAuthorization: Bearer ${token}` };
