# n8n-nodes-wikijs

An n8n community node for single-page CRUD operations against the Wiki.js 3 REST API.

## Setup

Install this package as an n8n community node. Create a **Wiki.js API** credential with the instance base URL (for example, `https://wiki.example.com`, with or without a trailing slash) and a bearer API token with page permissions. The node resolves the single site from the base URL hostname, so you do not need to enter a site ID manually.

The node uses the `/_api` endpoints documented by your instance at `https://your-wiki.example.com/_api`. It does not use the older Wiki.js GraphQL API.

## Page operations

- **Create**: Provide a path, title, and page source. Pages are always created with the `markdown` editor. Optional fields include description, locale, publish state, and tags.
- **Get**: Select the page by ID or by path. The default output contains `id`, `path`, `title`, `description`, `tags`, `render` (HTML), and `content` (Markdown). Enable **Return Page Properties** to return the complete Wiki.js page object and all other metadata.
- **Get Many**: Provide a folder path (use `/` for the site root), plus depth and limit, to list many pages.
- **Update**: Select the page by ID or by path, then choose only the fields you want to change under **Fields to Update**.
- **Delete**: Select the page by ID or by path. A successful delete returns `{ "success": true }` because the API responds with HTTP 204 and no body.

Each input item operates on one page. Create and update return the API's `{ "ok", "message", "page" }` response; Get returns the page directly. Update and Delete use page UUIDs internally; Get uses a selected page path. The token needs appropriate page read/write permissions on the selected site.

## Asset operations

- **Create**: Upload a new asset from binary data or base64, choosing the file name and an optional folder path.
- **Get Many**: List assets in the wiki.
- **Get**: Fetch a single asset by ID or by path. Enable **Download Binary** to download the file content.
- **Update**: Rename an asset or move it to another folder, selected by ID or by path.
- **Delete**: Delete an asset, selected by ID or by path.

## Folder operations

- **Create**: Create a folder under an optional parent path.
- **Get Many**: List folders in the wiki.
- **Get**: Fetch a single folder by ID or by path.
- **Update**: Rename a folder, selected by ID or by path.
- **Delete**: Delete a folder, selected by ID or by path.

## Development

Run `npm run build` and `npm run lint` in this package. To try the node in n8n locally, run `npm run dev` with Docker or Podman available.