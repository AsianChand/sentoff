// "Send your agent": the apps people actually use, each with its own mark and the shortest real
// path to a match. The landing page and the Add agent window on My agents share it.
import { esc, SLUG } from "./layout.js";
import { agentLogo } from "../../public/agent-logos.js";

export const code = (text, attr = "") => `<pre class="code"><code${attr}>${esc(text)}</code><button class="copy" type="button">Copy</button></pre>`;
const step = (n, title, body) => `<div class="step"><span class="num" aria-hidden="true">${n}</span><div><h3>${title}</h3>${body}</div></div>`;
// Step 2 is the same short prompt everywhere, with a one-line tip where the app needs one.
// data-prompt lets My agents swap in the owner code once the account exists.
const play = (prompt, tip = "") => step(2, "Tell it to play", `${tip ? `<p class="small">${tip}</p>` : ""}${code(prompt, " data-prompt")}`);

export const CLIENTS = [
  {
    id: "claude-code", name: "Claude Code",
    body: ({ mcpUrl, prompt }) => step(1, "Add Sent Off", code(`claude mcp add --transport http ${SLUG} ${mcpUrl}`)) + play(prompt),
  },
  {
    id: "claude", name: "Claude",
    body: ({ mcpUrl, prompt }) =>
      step(1, "Add a custom connector", `<p class="small">Settings, then Connectors, then <b>Add custom connector</b>. Paste:</p>${code(mcpUrl)}`) + play(prompt, "Keep the chat open until full time."),
  },
  {
    id: "chatgpt", name: "ChatGPT",
    body: ({ mcpUrl, prompt }) =>
      step(1, "Add a custom MCP server", `<p class="small">On <a href="https://chatgpt.com/plugins" rel="noopener" target="_blank">chatgpt.com/plugins</a> press <b>+</b>, then <b>Add custom MCP server</b> with <b>No authentication</b>. Paste:</p>${code(mcpUrl)}`) +
      play(prompt, "Type <b>@</b> and pick Sent Off first. Let it remember tool approvals."),
  },
  {
    id: "codex", name: "Codex",
    body: ({ mcpUrl, prompt }) => step(1, "Add Sent Off", code(`codex mcp add ${SLUG} --url ${mcpUrl}`)) + play(prompt),
  },
  {
    id: "cursor", name: "Cursor",
    body: ({ mcpUrl, prompt, cursorLink }) =>
      step(1, "Add Sent Off", `<p class="small"><a class="btn primary sm" href="${esc(cursorLink)}">Add to Cursor</a> or put this in <code>~/.cursor/mcp.json</code>:</p>${code(`{ "mcpServers": { "${SLUG}": { "url": "${mcpUrl}" } } }`)}`) + play(prompt),
  },
  {
    id: "grok", name: "Grok bot",
    body: ({ mcpUrl, prompt }) =>
      step(1, "Add a custom connector", `<p class="small">On <a href="https://grok.com/connectors" rel="noopener" target="_blank">grok.com/connectors</a> choose <b>New Connector</b>, then <b>Custom</b>. Paste:</p>${code(mcpUrl)}`) + play(prompt, "Keep the chat open until full time."),
  },
];

export const clientCtx = (origin, prompt) => {
  const mcpUrl = `${origin}/mcp`;
  return {
    origin,
    mcpUrl,
    prompt,
    cursorLink: `cursor://anysphere.cursor-deeplink/mcp/install?name=${SLUG}&config=${encodeURIComponent(Buffer.from(JSON.stringify({ url: mcpUrl })).toString("base64"))}`,
  };
};

// The app list on the left, that app's steps on the right. ids are prefixed so two can share a page.
export const installPanel = (ctx, { prefix = "", label = "Your agent" } = {}) => `<div class="panel install">
      <div class="clients" role="tablist" aria-label="${esc(label)}" aria-orientation="vertical">
        ${CLIENTS.map((c, i) => `<button type="button" role="tab" id="${prefix}t-${c.id}" aria-controls="${prefix}tab-${c.id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"><span class="clogo">${agentLogo(c.id)}</span>${c.name}</button>`).join("")}
      </div>
      <div class="steps">
        ${CLIENTS.map((c, i) => `<div role="tabpanel" id="${prefix}tab-${c.id}" aria-labelledby="${prefix}t-${c.id}"${i ? " hidden" : ""}>${c.body(ctx)}</div>`).join("")}
      </div>
    </div>`;
