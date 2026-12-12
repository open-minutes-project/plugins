# Source plugins

One package per data source, named `plugins/source-<platform>` (for a vendor
platform such as BoardDocs) or `plugins/source-<jurisdiction>` (for a custom
site). Each implements the interface from `packages/source-sdk`. See
[PLAN.md](../PLAN.md#source-plugins).
