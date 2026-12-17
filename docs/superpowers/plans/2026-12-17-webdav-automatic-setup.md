# WebDAV automatic setup

User requirement: ordinary users enter their WebDAV service address and credentials; SaveTab prepares its storage without instructions to create folders or concatenate paths. Publish the fix to the existing GitHub repository and include an installable ZIP in a new Release.

The chosen approach uses a provider-specific default only for the exact Nutstore root (`dav.jianguoyun.com/dav/`), which resolves to `SaveTab/savetab.json`. Explicit JSON addresses and all existing custom directory addresses continue to resolve to the same files. This avoids changing working custom configurations.

On an initial missing-file read followed by a missing-parent PUT (404/409), create the target collection using MKCOL, resolving missing ancestors with bounded recursion, then restart the GET/merge/conditional-PUT sequence. A concurrent device may have written while the collection was created, so a blind PUT is prohibited. Directory preparation is independent from the existing ETag conflict retry budget. Do not issue MKCOL to the server root. Authentication, permissions, unavailable collection creation, timeouts and invalid remote JSON remain errors which preserve local data.

- [x] Add failing transport tests for exact Nutstore root normalization, custom path compatibility, missing directory creation, nested parents, existing collections, simultaneous initialization, invalid data discovered after directory setup, permission failures and finite retry bounds.
- [x] Implement directory preparation with the existing authenticated, bounded request helper; preserve conditional writes and validation.
- [x] Rename the field to WebDAV 服务器地址, use the Nutstore root as example, and explain automatic setup in plain language. Update README and Release notes.
- [x] Extend the real two-profile browser fixture to reject writes without a collection; exercise automatic creation and subsequent reuse via an explicit file address. Transport tests cover the official Nutstore root and custom path resolution.
- [x] Run relevant unit tests, static checks, packaged Chromium tests and independent review. Build v0.1.2; push code/tag; confirm Actions and download/checksum the Release assets. Test 50008825028 and Release 50008835085 succeeded; the public ZIP matches all 19 source files and the local SHA-256.
