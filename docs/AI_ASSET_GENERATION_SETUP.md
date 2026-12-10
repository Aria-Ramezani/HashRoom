# AI Asset Generation Setup (SpriteCook + fal.ai)

## 1. SpriteCook (Primary Pixel-Art Asset Service)
- **Installation Method**: Global Antigravity plugin cloned from `https://github.com/SpriteCook/antigravity-plugin` (v0.1.1) into `C:\Users\parmis\.gemini\config\plugins\spritecook`.
- **MCP Endpoint**: `https://mcp.spritecook.ai/mcp/oauth` (Streamable HTTP + OAuth).
- **Authentication**: Browser-based OAuth via Antigravity Customizations -> Installed -> MCP Servers -> `spritecook` -> **Authenticate**.
- **Included Skills**: `spritecook-generate-sprites`, `spritecook-generate-tilesets`, `spritecook-animate-assets`, `spritecook-build-ui-kits`, `spritecook-polish-sprites`, `spritecook-upload-assets`, `spritecook-use-presets`, `spritecook-use-dual-grid-tilesets`, `spritecook-use-assets-in-godot`, `spritecook-connect-mcp`, `spritecook-workflow-essentials`.

## 2. fal.ai (Secondary Image Generation & Model Discovery)
- **Configuration File**: `C:\Users\parmis\.gemini\config\mcp_config.json`
- **MCP Endpoint**: `https://mcp.fal.ai/mcp-relay` (Remote MCP, Streamable HTTP + OAuth).
- **Authentication**: Browser-based OAuth via Antigravity MCP Servers -> `fal` -> **Authenticate**.

## 3. Restarting / Refreshing MCP Connections
1. Open **Customizations** in Antigravity.
2. Go to **Installed** -> **MCP Servers**.
3. Refresh or restart the `spritecook` and `fal` servers if they do not appear immediately.

## 4. Security & Cost Control
- Neither integration stores API keys or OAuth tokens in Git-tracked files.
- Do not run image/animation/video generation without checking model pricing and confirming credit usage.
