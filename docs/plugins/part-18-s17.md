# PLUGINS §17 — The catalogue and installing by address (目录与安装)

Part of [PLUGINS.md](../PLUGINS.md)

## 17. The catalogue and installing by address (目录与安装)

A catalogue is a document someone else publishes. The **catalogue** itself does not host zips; this server can still run
its own plugin market (`server/market.js`, `/market`, `var/plugin-market/` — see [`PLUGIN-MARKET.md`](../PLUGIN-MARKET.md)),
and installing by **address** here checks only `sha256` (Ed25519 signing is a market-upload feature, not an address
install check). The
format is `schemas/catalog.schema.json` and `shared/plugins/catalog.js`: `{ "catalog": 1, "name", "plugins": [ { "id",
"name", "version", "class", "description", "url", "sha256", "bytes", "homepage", "license", "authors", "app" } ] }`.
`url` is an https address of a zip. `sha256` is the SHA-256 of that zip. `docs/plugin-catalog.example.json` is an
example whose addresses do not exist.

`node tools/plugin.mjs install <zip path | https URL> [--sha256 <hex>] [--force]` installs into `plugins/<id>/`. A file
on this machine installs as it is, including a Windows drive (`C:/…`, `C:\…`) and a UNC path (`\\server\…`, `//server/…`).
An https address is accepted only with `--sha256`. The hash is checked on the bytes. The download stops at 512 MB
(`PLUGIN_MAX_BYTES`, the largest class ceiling). One deadline covers the connection, every redirect and the body. A redirect is followed
only when the next address is still public https on port 443. A literal private, loopback, link-local or `.local`
address is refused before the request, and so is an address that resolves to one of those. The zip is extracted with
the same protections as any plugin zip (no path traversal, no symbolic link, no file-count or size bomb, no two paths
that differ only by case, no ZIP64 extra on the local header) into a temporary folder. `check` must pass (a warning
does not stop it) before the folder is renamed into `plugins/<id>/`. The same id is left untouched unless `--force`,
which moves the old folder to `plugins/_replaced/<id>-<time>/` and does not delete it. No file in the package is
imported or run.

`node tools/plugin.mjs catalog <file | https URL> [--json]` lists the entries and marks each one installed, updatable
or incompatible with this build (`app`, every class). A missing `app` is compatible. An empty `app` is not a valid
catalogue, and a present `app` this build cannot read is incompatible. Fetching the catalogue document does not
require a hash of the document. It is still public https on port 443 only, capped, and it does not follow a redirect
to a non-public address or off https. The same id twice is refused by `readCatalog` and by this repository's schema
validator (`uniqueItemProperties`). A stock JSON Schema editor that ignores that keyword will not see the duplicate.

The studio page 「从目录安装」 (`/studio/`) takes a catalogue address or a catalogue file the browser already has. The
browser posts the text. It does not download the zip and upload it. The server downloads, on this machine and the LAN,
with the studio key. The browser cannot name a path on the server's disk.

An operator may name extra download hosts in `plugins/config.json` `allowDownloadHosts` (a string array in the same
file as the room policy; `policy.js` ignores the key) or in `SP_PLUGIN_DOWNLOAD_ALLOW` (comma-separated). An entry is
an exact host, `host:port`, or `[ipv6]` / `[ipv6]:port`. There are no wildcards. The default is empty. A catalogue
document cannot add a host. A missing or broken list does not block a public download.

[ASSUMED] a zip download waits 60 seconds and a catalogue document 20 seconds. That one deadline covers the body, and
there are at most 5 redirects. Only port 443 unless the allowlist names the host. The allowlist names above are the
operator's. A leading `//` is a file path, not a protocol-relative URL. `2001::/32` and the whole `2002::/16` are
refused, as is every IPv4-mapped IPv6 address. The download does not pin a certificate beyond Node's default TLS
check. A catalogue document is at most 1 MB. Field limits are in `CATALOG_LIMITS`. A missing `app` is compatible; an
empty one is not. Whether an installed copy is older ignores a pre-release suffix. Case folding of a zip path is
Unicode `toLowerCase` of each segment. A class this build does not load may still be stored when the check passes;
it is not executed. `uniqueItemProperties` is a keyword of this repository's validator, not of stock JSON Schema.
